import { useState } from "react";
import { BookOpen, ArrowUp, MagnifyingGlass } from "@phosphor-icons/react";

// The SARAI user handbook: every screen, every rule, in plain language. Visible to every user.
// Keep it in step with CLAUDE.md "Billing rulings" when a rule changes.

const Who = ({ roles }) => (
  <span className="ml-2 text-xs font-normal px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 align-middle">
    {roles}
  </span>
);

const Steps = ({ items }) => (
  <ol className="list-decimal ml-5 space-y-1">{items.map((t, i) => <li key={i}>{t}</li>)}</ol>
);

const Points = ({ items }) => (
  <ul className="list-disc ml-5 space-y-1">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
);

const Note = ({ children, tone = "blue" }) => {
  const c = tone === "red" ? "bg-red-50 border-red-200 text-red-800"
    : tone === "amber" ? "bg-amber-50 border-amber-200 text-amber-900"
    : "bg-blue-50 border-blue-200 text-blue-900";
  return <div className={`mt-3 p-3 rounded-lg border text-sm ${c}`}>{children}</div>;
};

const SECTIONS = [
  {
    id: "start", title: "1. Getting started", roles: "Everyone",
    body: (<>
      <p>SARAI is the booking, billing and accounts system for the guesthouse. Everything a guest pays, and every report the
        accountant uses, comes from what is entered here — so correct entries are the whole job.</p>
      <h4 className="font-semibold mt-3">Who can do what</h4>
      <Points items={[
        "Administrator: everything, including rates, users, corrections, special rates, waiving penalties and closing a month.",
        "Staff: bookings, check-in, check-out, extensions, cancellations, rooms, toiletry, feedback, reports, daily cash, backups.",
        "Viewer: can look at everything allowed to them but cannot change anything.",
      ]} />
      <h4 className="font-semibold mt-3">Logging in</h4>
      <Points items={[
        "Use the username and password the administrator gave you. After several wrong passwords the login is locked for a while.",
        "Log out (bottom of the menu) when you leave the desk. Never share a login: every action is recorded against the person logged in.",
      ]} />
      <h4 className="font-semibold mt-3">Conventions</h4>
      <Points items={[
        "Dates are shown as dd/MM/yyyy. The guesthouse clock is Indian Standard Time.",
        "Amounts are in rupees with Indian grouping (₹1,00,000).",
        "Guests are only Org or Non-Org, plus a colour. Rank, service number and unit are NEVER entered in the app — they stay on paper only.",
      ]} />
    </>),
  },
  {
    id: "dashboard", title: "2. Dashboard", roles: "Everyone",
    body: (<>
      <Points items={[
        "Today's rooms: occupied, vacant, arrivals and departures at a glance.",
        "Net Revenue = all money actually received in the month (advances + payments at check-out) minus refunds paid. Each payment counts once, in the month it was received.",
        "Cancellation & Refund Tracking lists refunds still to be paid to guests.",
        "Today's cash (below Today's & Upcoming Bookings): the day's payments and the evening cash close — see section 10.",
      ]} />
      <Note>Net Revenue is cash received. The Reports show what was earned from stays in the month. The two differ when an advance
        is paid in one month for a stay in the next — that is normal.</Note>
    </>),
  },
  {
    id: "booking", title: "3. Making a booking", roles: "Staff, Administrator",
    body: (<>
      <Steps items={[
        "Bookings → New Booking.",
        "Enter the guest's name and 10-digit mobile number.",
        "Tick Organization if the guest is an Org member and choose the colour. If you leave it unticked the booking is Non-Org and you will be asked to confirm — Non-Org rates are higher.",
        "Choose check-in and check-out dates, the number of rooms, and the rooms (only free rooms are offered). A check-in date in the past needs a confirmation — check the month and year.",
        "Mix & match: if no single room is free for the whole stay, rooms can be chosen night by night.",
        "Advance: the box starts at the default (₹400 per room; none for a same-day booking). Type the amount ACTUALLY received — the app keeps what you type.",
        "Choose the payment mode and enter the receipt/UPI/card/bank reference, then save. A booking slip can be printed.",
      ]} />
      <Note tone="amber">Most month-end differences in 2026 came from guests saved as Non-Org by mistake and advances entered
        wrongly. Take a moment on these two boxes.</Note>
    </>),
  },
  {
    id: "checkin", title: "4. Check-in", roles: "Staff, Administrator",
    body: (<>
      <Steps items={[
        "Find the booking (search by guest, booking number or room) and press Check In.",
        "Enter phone, age, gender and full address (at least 10 characters). Add alternate contacts if given.",
        "For each room, mark whether the main guest (Self) is in it and add each family member staying in that room.",
        "Org booking: for EVERY family member answer \"Org card seen?\" — Yes (Org rate) or No (Non-Org rate). There is no default; check-in will not go ahead until each one is answered. A room with anyone without a card is billed at the Non-Org rate.",
        "If any room will be billed Non-Org you are shown which and why — confirm only if correct.",
        "If the guest said they will leave early, enter the planned early check-out date now. Only then are they billed for the nights actually stayed.",
        "Extra beds asked for at check-in are noted only — they are charged at check-out for the nights actually used.",
        "Press Check In. For Org guests the Org Data Form PDF downloads: print it and fill it by hand.",
      ]} />
      <h4 className="font-semibold mt-3">Arriving early</h4>
      <p>A guest may be checked in before the booked date. The screen shows an early-arrival notice; the check-in date moves to
        today and the extra night(s) are added to the bill. If another booking holds the room on those nights, change the room first.</p>
      <h4 className="font-semibold mt-3">Rate changed since booking</h4>
      <p>If the room rates changed between booking and arrival, you are shown the old and new total and must confirm the new one.</p>
    </>),
  },
  {
    id: "during", title: "5. During the stay: extend, change rooms, amend", roles: "Staff, Administrator",
    body: (<>
      <Points items={[
        "Extend: on a checked-in booking press Extend, pick the new check-out date, review the plan and the extra charge, confirm. The extra nights are billed at the booking's rate.",
        "Change rooms (before check-in): use the room change option on a confirmed booking.",
        "Amend (before check-in): change dates, rooms or advance. Any extra advance received is recorded as a payment. If the new total is less than the advance, a refund due is shown.",
        "Overdue reminder: the red banner at the top of Bookings lists guests still checked in after their planned check-out date. If they have left, check them out (the screen opens at the booked date). If they are staying on, use Extend.",
        "Stale bookings: the amber banner lists confirmed bookings whose dates have passed without a check-in. Mark departed if they stayed; otherwise cancel.",
      ]} />
    </>),
  },
  {
    id: "checkout", title: "6. Check-out and billing", roles: "Staff, Administrator",
    body: (<>
      <Steps items={[
        "Press Check Out on the booking.",
        "Check-out date: defaults to today (or the booked date if the guest is overdue). Enter the date the guest REALLY left.",
        "Extra beds: enter beds used and days used. If the bed was not used on the last nights of the stay, set \"First night with the extra bed\". The bed nights are listed.",
        "The bill on screen is calculated by the server — the same figure every report will use. Do not work it out by hand.",
        "Enter the amount being paid now, the payment mode and the reference.",
        "If the amount differs from the amount due you must type the reason (for example \"guest will pay tomorrow\"). First check: an advance not entered? an extra bed not entered? a wrong rate?",
        "Fill in the guest feedback and finish. The receipt shows the app's bill number.",
      ]} />
      <h4 className="font-semibold mt-3">Billing rules</h4>
      <Points items={[
        "Late check-out: billed to the date entered. If that is 2 or more nights after the booked date you must confirm, and the extra amount is shown. If the guest really left on the booked date, change the date instead.",
        "Early check-out: billed for nights actually stayed only if the guest said so at check-in; otherwise for the full booked stay. An administrator can tick \"Waive this charge\" on the check-out screen — the waiver is recorded with who did it and how much.",
        "Extra beds: ₹75 per bed per night, charged only at check-out, for the nights actually used. Each bed-night counts in the month of that night.",
        "Special rate: a booking given a negotiated rate (e.g. a bulk booking) shows \"Special rate\" and is billed at it everywhere.",
      ]} />
    </>),
  },
  {
    id: "cancel", title: "7. Cancellations and refunds", roles: "Staff, Administrator",
    body: (<>
      <Points items={[
        "Only a booking that has NOT been checked in can be cancelled. A guest who has checked in is checked out instead; a check-in made by mistake is undone by an administrator deleting the booking.",
        "The refund follows the cancellation policy in Settings (by hours before arrival); it is never more than the advance.",
        "Pending refunds appear on the Dashboard. Mark a refund paid when the money is returned — it is then deducted in Net Revenue.",
        "Guest history (Bookings → guest history) shows, for each guest, what they paid, every refund (paid with date and reference, or still pending) and money handed back at check-out.",
      ]} />
    </>),
  },
  {
    id: "rooms", title: "8. Rooms", roles: "Everyone (changes: Staff, Administrator)",
    body: (<>
      <Points items={[
        "Shows every room, its category (Cat I / Cat II) and status (available, occupied, maintenance).",
        "Put a room under maintenance to stop it being booked.",
        "Renaming a room or changing its category or floor is for administrators only, because it changes the rate it is billed at.",
      ]} />
    </>),
  },
  {
    id: "reports", title: "9. Reports", roles: "Everyone",
    body: (<>
      <p>Five tabs, all calculated from one shared calculation so they always agree:</p>
      <Points items={[
        "Monthly Summary: guests by colour, room-days by category, licence fees, room rent, extra beds, grand total; printable as PDF.",
        "Room Occupancy: each room's occupied days, occupancy %, bookings and revenue; PDF and Excel.",
        "Room Allotment: every booking in the period with rooms, nights and amount.",
        "Guest Details: everyone who stayed, with the party members.",
        "Manual Excel: the month in the accountant's register layout (without service data).",
      ]} />
      <Note>A stay crossing a month end is split night by night between the two months. Extra beds go with their nights.
        Money RECEIVED is on the Dashboard, money EARNED is in the Reports.</Note>
    </>),
  },
  {
    id: "dailycash", title: "10. Daily cash close (every evening)", roles: "Staff, Administrator",
    body: (<>
      <Steps items={[
        "Dashboard → Today's cash (below Today's & Upcoming Bookings). It opens on today; pick another date and press Show if needed.",
        "You see every payment received that day — by mode (cash, UPI, card, bank) and booking by booking — and money handed back.",
        "Count the cash box and check the UPI/bank statement for the day.",
        "Press \"Close the day\" and enter what you counted for each mode.",
        "If it matches, the day is closed. If not, give the reason (for example \"₹500 UPI not yet showing\"). The difference and reason are kept.",
      ]} />
      <Note tone="amber">Do this every evening. A missing or wrong entry found the same day is easy to fix; found at month end it
        is not.</Note>
    </>),
  },
  {
    id: "monthend", title: "11. Month end: audit and closing the month", roles: "Everyone (close: Administrator)",
    body: (<>
      <Steps items={[
        "In the first days of a month, open Audit in the menu. It audits the month just ended and changes nothing.",
        "Watch the checklist tick off: green = fine, amber = look at it, red = must be fixed. Each check shows its result in rupees and bookings.",
        "Below, each item to check is a card: booking, dates, room, billed and paid, the app's likely cause and the reason staff typed at check-out.",
        "Check each card against the register and record what you found: Genuine due / refund, Checked: the app is correct, or Needs correction (a note is required except for 'correct').",
        "Fix anything that needs correction (see Corrections), then press Run again.",
        "Download audit (PDF) for the accountant. 'Copy for Claude' copies the technical details if you want help.",
        "When everything is reviewed, an administrator presses Close (the month) on the same page.",
        "Historical audit: choose an earlier month to re-check it later (e.g. if a claim is made). It can be reviewed and printed, not closed.",
      ]} />
      <h4 className="font-semibold mt-3">After a month is closed</h4>
      <Points items={[
        "Nothing can change it silently. Staff are refused any change that would alter its money.",
        "An administrator is asked for a reason; the change is then listed against that month as an adjustment.",
        "\"Closed months\" shows each month's closed figure, its adjustments and today's figure, and warns if they do not add up.",
        "\"Reopen\" needs a reason and is logged.",
      ]} />
    </>),
  },
  {
    id: "admin", title: "12. Administrator tools", roles: "Administrator",
    body: (<>
      <h4 className="font-semibold">Special rate</h4>
      <p>Bookings → Amount column → "Set special rate". Enter the rates as <code>rent+licence</code> for Cat I and Cat II, e.g.
        <code> 470+30, 385+15</code>, and the reason. The booking is re-priced and every bill and report follows. Clear the box to remove it.</p>
      <h4 className="font-semibold mt-3">Waive an early check-out charge</h4>
      <p>On the check-out screen, tick "Waive this charge". Recorded with your name and the amount waived.</p>
      <h4 className="font-semibold mt-3">Bill numbers</h4>
      <p>Reports → Bill numbers. Before the first app bill you may set the starting number (e.g. the next number of the paper
        bill book). After that the series cannot be restarted: numbers are never reused and cancelled bills keep theirs.</p>
      <h4 className="font-semibold mt-3">Approved data corrections</h4>
      <p>Reports → Approved data corrections. Corrections to specific past bookings agreed after a check. Preview changes
        nothing; Apply takes a full backup first and keeps every original value; Undo last puts them back. Only named bookings are
        touched, each only if it still holds the values that were checked.</p>
      <h4 className="font-semibold mt-3">Users</h4>
      <p>User Management: create users (Administrator, Staff or Viewer), reset passwords, deactivate leavers.</p>
      <h4 className="font-semibold mt-3">Settings</h4>
      <p>Room categories and rates (room rent + licence fee for Org Cat I, Org Cat II, Non-Org), scheduled rate changes, default
        advance, cancellation policy, rooms. A rate change applies to stays by their check-in date, so past bills never change.</p>
    </>),
  },
  {
    id: "backup", title: "13. Backups", roles: "Staff, Administrator",
    body: (<>
      <Points items={[
        "A full backup runs automatically every day (and catches up if the server was asleep).",
        "Backup & Restore → \"Save a backup to this computer\" downloads a complete copy. Do this at least at every month end and keep the file safe — the server's own copies can be lost when it is updated.",
        "Restore is for emergencies only and must be done by the administrator.",
      ]} />
    </>),
  },
  {
    id: "toiletry", title: "14. Toiletry and feedback", roles: "Staff, Administrator",
    body: (<>
      <Points items={[
        "Toiletry: add items with a minimum stock level, record stock received and quantities used (optionally by room); kits issued at check-in are recorded automatically. Print the usage report for any period.",
        "Feedback: guest feedback taken at check-out, with ratings, for review.",
      ]} />
    </>),
  },
  {
    id: "rules", title: "15. Golden rules for error-free accounts", roles: "Everyone",
    body: (<>
      <Steps items={[
        "Org or Non-Org: decide at booking, confirm at check-in (\"Org card seen?\" for every family member).",
        "Enter the advance actually received, with the correct mode and reference.",
        "Check out on the day the guest leaves, with the real date. Clear the red overdue banner daily.",
        "Enter every extra bed at check-out, with the nights it was used.",
        "Collect exactly the amount shown. If not, give the reason when asked.",
        "Close the daily cash every evening.",
        "Never write service data (rank, number, unit) into the app.",
        "If something looks wrong, do not work around it — tell the administrator.",
      ]} />
    </>),
  },
  {
    id: "faq", title: "16. Questions and problems", roles: "Everyone",
    body: (<>
      <Points items={[
        "\"Room already booked for these dates\": another booking holds the room. Choose another room or change that booking first.",
        "\"Could not calculate the bill\": use Amend Amount to enter the amount by hand and tell the administrator.",
        "A change is refused because a month is closed: only an administrator can make it, with a reason.",
        "A figure in a report looks wrong: run the Audit check (administrator) — it names the bookings behind any difference.",
        "The app is slow the first time in the morning: the server wakes up from sleep; wait a minute and try again.",
      ]} />
    </>),
  },
];

export default function Handbook() {
  const [q, setQ] = useState("");
  const go = (id) => document.getElementById(`hb-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const top = () => document.getElementById("hb-top")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const term = q.trim().toLowerCase();
  // Search matches section titles and their text.
  const textOf = (node) => {
    if (node == null || typeof node === "boolean") return "";
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(textOf).join(" ");
    const p = node.props || {};
    return [textOf(p.children), ...(p.items || []).map(textOf)].join(" ");
  };
  const shown = SECTIONS.filter((s) => !term || `${s.title} ${textOf(s.body)}`.toLowerCase().includes(term));

  return (
    <div className="space-y-4" id="hb-top" data-testid="handbook">
      <div>
        <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-3">
          <BookOpen size={36} weight="duotone" className="text-blue-500" />
          User Handbook
        </h1>
        <p className="text-slate-500 mt-1">How to use SARAI, step by step. Tap a topic to jump to it.</p>
      </div>

      <div className="relative max-w-md">
        <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the handbook (e.g. extra bed, refund)"
          className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm" data-testid="handbook-search" />
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        <nav className="lg:w-64 lg:flex-shrink-0">
          <div className="lg:sticky lg:top-4 p-3 rounded-xl border border-slate-200 bg-white">
            <p className="font-semibold text-slate-700 mb-2">Contents</p>
            <ul className="space-y-1 text-sm">
              {shown.map((s) => (
                <li key={s.id}>
                  <button onClick={() => go(s.id)} className="text-left text-blue-700 hover:underline" data-testid={`toc-${s.id}`}>
                    {s.title}
                  </button>
                </li>
              ))}
              {shown.length === 0 && <li className="text-slate-500">Nothing matches "{q}".</li>}
            </ul>
          </div>
        </nav>

        <div className="flex-1 space-y-4 min-w-0">
          {shown.map((s) => (
            <section key={s.id} id={`hb-${s.id}`} className="p-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 scroll-mt-4">
              <h2 className="text-lg font-bold text-slate-800 mb-2">{s.title}<Who roles={s.roles} /></h2>
              {s.body}
              <button onClick={top} className="mt-3 text-xs text-slate-500 hover:text-blue-700 flex items-center gap-1">
                <ArrowUp size={12} /> Back to contents
              </button>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
