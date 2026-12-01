# Accounting controls so the app can replace the register (Dec 2026)

Status 1 Dec 2026: items 1-5 below are all BUILT (owner approved).

Every mismatch found in the September and October reconciliations came from one of five causes:
a wrong entry accepted silently (advance, beds, Org/Non-Org), a rule the app applied that staff do
not (penalty, Org rule), a missing feature (special rates), a stay left open (BK1293), or a money
line with no date (extra beds). Items already live are marked DONE.

1. **Every rupee belongs to a night or to a payment date.** Room nights already split by month.
   Extra beds are the exception (one lump at check-out). Proposal: at check-out record WHICH
   nights each bed was used (default: the last N nights of the stay, editable). Each bed-night then
   lands in its own month like a room night: a stay checking out on the 1st puts every bed-night
   in the old month; a stay running to the 2nd puts the night of the 1st in the new month. Cash
   stays in the month it was received (Net Revenue). This covers the owner's suggested rule
   exactly and also longer stays.
2. **Close the month.** After the Audit check is clean, an administrator presses "Close month".
   Nothing may then silently change that month: a later change (late correction, refund) is
   refused for staff, and for an administrator is booked as a dated adjustment in the current
   month, shown on both months' reports. Closed figures can never drift again.
3. **App bill numbers.** The app issues the bill number (sequential, never reused, cancelled
   bills kept), printed on the receipt. This is the register's bill-number column, replaced.
4. **Daily cash close.** Each evening a one-screen summary: cash and UPI received today, by
   booking, to tick against the cash box and the UPI statement. A mismatch is caught the same day.
5. **Org confirmation at check-in.** A tick "Org card seen" per person (no number stored), which
   sets the room's rate. DONE in part: confirmation prompts on Non-Org at booking and check-in.
6. Already live: payment must equal the bill unless a reason is given; late check-out confirmation;
   overdue check-out reminder; administrator penalty waiver; special rates for bulk bookings;
   the advance field keeps what staff type; Audit check with payments-log check.
