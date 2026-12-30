//! FR-63 / DD-102: the one place that decides which lots a draw takes from.
//!
//! Pure arithmetic over one item's lots, so the previews and the real writes cannot differ. The
//! allocation strategy owns the lot order (FIFO = oldest first) and passes the lots in that order;
//! the user's picks come before it.
use serde::{Deserialize, Serialize};

use crate::core::constants::EPS;

/// A lot the user picked for a line. The position in the list is the order it is used in.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LotPick {
    pub purchase_item_id: i64,
    /// Base units to take from this lot, exactly. `None` = as many as the line still needs.
    #[serde(default)]
    pub quantity: Option<f64>,
}

/// One line's demand on the item.
#[derive(Debug, Clone, Copy)]
pub struct DrawRequest<'a> {
    pub quantity: f64,
    pub picks: &'a [LotPick],
}

/// Why a line's picks cannot be used as they are.
#[derive(Debug, Clone, PartialEq)]
pub enum PickProblem {
    /// The same lot is picked twice on one line.
    Duplicate { lot_id: i64 },
    /// A typed quantity is not a finite number above 0.
    BadQuantity { lot_id: i64 },
    /// The typed quantities add up to more than the line needs.
    OverLine { picked: f64, needed: f64 },
    /// A typed quantity is more than the lot has free for this line.
    OverFree { lot_id: i64, picked: f64, free: f64 },
    /// Only lots with a typed (exact) quantity still have stock: `short` units have no lot.
    OnlyTypedLeft { short: f64 },
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct PlannedDraw {
    /// `(lot id, units)` in the order they are drawn; a lot appears once.
    pub takes: Vec<(i64, f64)>,
    /// Units free for this line's picks per lot (what earlier lines' picks leave), in lot order.
    pub free: Vec<(i64, f64)>,
    /// A line with a problem may have fewer `takes` than it needs and must not be written.
    pub problem: Option<PickProblem>,
}

/// Walks `lots` (`(lot id, remaining)`, in the strategy's order) for all lines of one operation.
///
/// 1. Every line's picks, in line order. Inside a line the typed quantities are set aside first;
///    picks without a quantity share the rest in pick order.
/// 2. What lines with picks still need, from the lots they did not type a quantity for.
/// 3. Lines without picks, in line order.
///
/// So an automatic line never takes a unit another line picked. Stock that runs out is not a
/// problem here: the takes just add up to less than the quantity.
pub fn plan_lot_draws(lots: &[(i64, f64)], lines: &[DrawRequest<'_>]) -> Vec<PlannedDraw> {
    let mut left: Vec<(i64, f64)> = lots.to_vec();
    let mut out: Vec<PlannedDraw> = Vec::with_capacity(lines.len());
    for line in lines {
        let mut plan = PlannedDraw { free: left.clone(), ..Default::default() };
        if line.quantity > EPS && !line.picks.is_empty() {
            match take_picks(&mut left, line) {
                Ok(takes) => plan.takes = takes,
                Err(p) => plan.problem = Some(p),
            }
        }
        out.push(plan);
    }
    for with_picks in [true, false] {
        for (line, plan) in lines.iter().zip(out.iter_mut()) {
            if line.picks.is_empty() == with_picks || plan.problem.is_some() {
                continue;
            }
            let typed = |id: i64| line.picks.iter().any(|p| p.purchase_item_id == id && p.quantity.is_some());
            let mut need = line.quantity - plan.takes.iter().map(|t| t.1).sum::<f64>();
            for lot in left.iter_mut().filter(|l| !typed(l.0)) {
                if need <= EPS {
                    break;
                }
                let take = lot.1.min(need);
                if take <= 0.0 {
                    continue;
                }
                lot.1 -= take;
                need -= take;
                match plan.takes.iter_mut().find(|t| t.0 == lot.0) {
                    Some(t) => t.1 += take,
                    None => plan.takes.push((lot.0, take)),
                }
            }
            let held_back: f64 = left.iter().filter(|l| typed(l.0)).map(|l| l.1).sum();
            if need > EPS && held_back + EPS >= need {
                plan.problem = Some(PickProblem::OnlyTypedLeft { short: need });
            }
        }
    }
    out
}

/// The picked part of one line. Takes from `left` only when every pick is valid.
fn take_picks(left: &mut [(i64, f64)], line: &DrawRequest<'_>) -> Result<Vec<(i64, f64)>, PickProblem> {
    let free_of = |left: &[(i64, f64)], id: i64| left.iter().find(|l| l.0 == id).map_or(0.0, |l| l.1);
    let mut typed_total = 0.0;
    for (n, p) in line.picks.iter().enumerate() {
        let lot_id = p.purchase_item_id;
        if line.picks[..n].iter().any(|q| q.purchase_item_id == lot_id) {
            return Err(PickProblem::Duplicate { lot_id });
        }
        if let Some(q) = p.quantity {
            if !q.is_finite() || q <= EPS {
                return Err(PickProblem::BadQuantity { lot_id });
            }
            let free = free_of(left, lot_id);
            if q > free + EPS {
                return Err(PickProblem::OverFree { lot_id, picked: q, free });
            }
            typed_total += q;
        }
    }
    if typed_total > line.quantity + EPS {
        return Err(PickProblem::OverLine { picked: typed_total, needed: line.quantity });
    }
    let mut open = (line.quantity - typed_total).max(0.0);
    let mut takes = Vec::new();
    for p in line.picks {
        let Some(lot) = left.iter_mut().find(|l| l.0 == p.purchase_item_id) else { continue };
        let take = match p.quantity {
            Some(q) => q.min(lot.1),
            None => {
                let t = lot.1.min(open);
                open -= t;
                t
            }
        };
        if take > EPS {
            lot.1 -= take;
            takes.push((lot.0, take));
        }
    }
    Ok(takes)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOTS: [(i64, f64); 3] = [(1, 5.0), (2, 5.0), (3, 9.0)];

    fn any(id: i64) -> LotPick {
        LotPick { purchase_item_id: id, quantity: None }
    }
    fn exact(id: i64, q: f64) -> LotPick {
        LotPick { purchase_item_id: id, quantity: Some(q) }
    }
    fn plan(lines: &[(f64, &[LotPick])]) -> Vec<PlannedDraw> {
        let reqs: Vec<_> = lines.iter().map(|&(quantity, picks)| DrawRequest { quantity, picks }).collect();
        plan_lot_draws(&LOTS, &reqs)
    }
    fn takes(q: f64, picks: &[LotPick]) -> Vec<(i64, f64)> {
        let p = plan(&[(q, picks)]).remove(0);
        assert_eq!(p.problem, None);
        p.takes
    }
    fn problem(q: f64, picks: &[LotPick]) -> PickProblem {
        plan(&[(q, picks)]).remove(0).problem.expect("a problem")
    }

    #[test]
    fn without_picks_it_walks_the_lots_in_order() {
        assert_eq!(takes(7.0, &[]), [(1, 5.0), (2, 2.0)]);
        // Beyond the stock: everything is taken, the caller reports the shortage.
        assert_eq!(takes(30.0, &[]), LOTS);
        assert_eq!(takes(0.0, &[]), []);
    }

    #[test]
    fn a_pick_is_used_first_and_the_oldest_lots_fill_the_rest() {
        assert_eq!(takes(7.0, &[any(2)]), [(2, 5.0), (1, 2.0)]);
        assert_eq!(takes(4.0, &[any(2)]), [(2, 4.0)]);
    }

    #[test]
    fn the_pick_order_decides_which_lot_is_split() {
        assert_eq!(takes(7.0, &[any(2), any(3)]), [(2, 5.0), (3, 2.0)]);
        assert_eq!(takes(7.0, &[any(3), any(2)]), [(3, 7.0)]);
    }

    #[test]
    fn typed_quantities_are_exact_and_set_aside_first() {
        assert_eq!(takes(7.0, &[exact(1, 3.0), exact(3, 4.0)]), [(1, 3.0), (3, 4.0)]);
        // Lot 1 is the oldest and has 2 more, but 3 was typed.
        assert_eq!(takes(7.0, &[exact(1, 3.0)]), [(1, 3.0), (2, 4.0)]);
        // The open pick gives only what the typed one leaves.
        assert_eq!(takes(7.0, &[any(2), exact(3, 4.0)]), [(2, 3.0), (3, 4.0)]);
    }

    #[test]
    fn bad_picks_are_named() {
        assert_eq!(problem(7.0, &[any(1), any(1)]), PickProblem::Duplicate { lot_id: 1 });
        assert_eq!(problem(7.0, &[exact(1, 0.0)]), PickProblem::BadQuantity { lot_id: 1 });
        assert!(matches!(problem(7.0, &[exact(1, f64::NAN)]), PickProblem::BadQuantity { lot_id: 1 }));
        assert_eq!(problem(7.0, &[exact(1, 4.0), exact(3, 4.0)]), PickProblem::OverLine { picked: 8.0, needed: 7.0 });
        assert_eq!(problem(7.0, &[exact(1, 6.0)]), PickProblem::OverFree { lot_id: 1, picked: 6.0, free: 5.0 });
        // 19 in stock, 18 wanted, but only 3 of lot 1's 5 are allowed.
        assert_eq!(problem(18.0, &[exact(1, 3.0)]), PickProblem::OnlyTypedLeft { short: 1.0 });
    }

    #[test]
    fn a_used_up_pick_gives_nothing_but_a_typed_one_is_refused() {
        assert_eq!(takes(2.0, &[any(99)]), [(1, 2.0)]);
        assert_eq!(problem(2.0, &[exact(99, 1.0)]), PickProblem::OverFree { lot_id: 99, picked: 1.0, free: 0.0 });
    }

    #[test]
    fn picks_of_any_line_come_before_automatic_lines() {
        let p = plan(&[(5.0, &[]), (4.0, &[any(1)])]);
        assert_eq!(p[1].takes, [(1, 4.0)]);
        assert_eq!(p[0].takes, [(1, 1.0), (2, 4.0)]);
    }

    #[test]
    fn two_lines_picking_one_lot_share_it_in_line_order() {
        let p = plan(&[(4.0, &[any(2)]), (4.0, &[any(2)])]);
        assert_eq!(p[0].takes, [(2, 4.0)]);
        assert_eq!(p[1].takes, [(2, 1.0), (1, 3.0)]);
        assert_eq!(p[1].free[1], (2, 1.0));
        let p = plan(&[(4.0, &[any(2)]), (4.0, &[exact(2, 2.0)])]);
        assert_eq!(p[1].problem, Some(PickProblem::OverFree { lot_id: 2, picked: 2.0, free: 1.0 }));
    }

    #[test]
    fn a_line_with_an_exact_lot_is_filled_before_automatic_lines() {
        // The automatic line must not use up lots 2 and 3 and leave line 2 only its exact lot.
        let p = plan(&[(3.0, &[]), (16.0, &[exact(1, 2.0)])]);
        assert_eq!(p[1].problem, None);
        assert_eq!(p[1].takes, [(1, 2.0), (2, 5.0), (3, 9.0)]);
        assert_eq!(p[0].takes, [(1, 3.0)]);
    }

    #[test]
    fn a_shortage_of_stock_is_not_a_pick_problem() {
        let p = plan(&[(30.0, &[exact(1, 5.0)])]);
        assert_eq!(p[0].problem, None);
        assert_eq!(p[0].takes.iter().map(|t| t.1).sum::<f64>(), 19.0);
    }
}
