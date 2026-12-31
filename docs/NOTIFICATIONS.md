# Calendar, phone notifications and the daily round

## What happens by itself on a school day (Nigerian time)

| When (change under Administration, Settings) | What |
|---|---|
| 7:00 am | Reminders of activities: 3 days before, the day before and on the morning. On Mondays, the week ahead. |
| 1:00 pm | A reminder to teachers who have not awarded points yet that day. |
| 4:00 pm | Every family's summary. Section heads and the super admin get the list of teachers who gave no points. |

Nothing of this goes out to teachers or families at weekends, on days marked "no school" in the calendar, or while no term is active. Awards given after the summary are in the next one. Phones stay quiet from 9 pm to 6 am, except for critical messages.

## The server must be awake

A free Render service goes to sleep after about 15 minutes without visitors, and nothing is sent while it sleeps. When somebody opens the app it wakes and catches up (summaries of up to four days), so nothing is sent twice, but it can be late. For messages at the set times, use a paid Render plan that stays on, or have an outside timer open `/api/health` every 10 minutes during school hours.

## Phone notifications

No account or key is needed: the server makes its own keys at the first start and keeps them with the school's data. (Optional: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` replace them.) Each person turns notifications on once per phone, on their first page or under **Notifications** in the account menu.

* Android: works in Chrome, also without installing.
* iPhone: iOS 16.4 or newer, and only after **Share, Add to Home Screen**, opened from that icon.
* Signing out on a phone stops its notifications. A phone notifies whoever signed in on it last.

## The school calendar

The super admin adds activities for the whole school or any section, section heads for their own section: one by one, or all at once from a CSV file (**Calendar, Add from a file**, with a sample file to fill in).

Tests: `npm test`, `npm run test:push`.

## Have Your Say and certificates

- **A poll is opened**: parents only, once for each poll. WhatsApp only when the administrator ticked it.
- **A parent writes to the school**: the super admin and the executives, and the head of the section when it is about a child in that section. The notification never contains the text.
- **An administrator replies**: only the parent who wrote.
- **Certificates are opened for a term**: parents and students.
