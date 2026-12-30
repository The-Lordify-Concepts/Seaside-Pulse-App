# WhatsApp alerts and phone sign-in: setup guide

PULSE sends two kinds of WhatsApp messages through Meta's official **WhatsApp Business Platform (Cloud API)**:

1. **Sign-in codes**: a 6-digit code when a parent or teacher signs in with their phone number.
2. **Alerts** to parents who agreed to them: points awarded, messages from the school, daily assignments, and "please confirm" requests.

Administrator accounts always sign in with email and password, never by phone.

Until the steps below are done, everything else works. The admin screen **Administration, WhatsApp alerts** shows "not set up", and the phone option does not appear on the sign-in page.

## 1. What you need from Meta (one-time, about an hour, plus Meta's review time)

1. A **Meta Business account** (business.facebook.com) for The Seaside Schools. Complete **Business Verification** (it lifts the daily limit on how many new people you can message).
2. A **WhatsApp Business Account** and a **phone number for it**. Use a number that is *not* already registered on the normal WhatsApp or WhatsApp Business app (or delete that WhatsApp account first). A new SIM kept for the school office is ideal.
3. In developers.facebook.com, create an **app** (type: Business) and add the **WhatsApp** product. Link it to your WhatsApp Business Account.
4. Create a **System User** (Business settings, Users, System users) with *Admin* access, give it the app and the WhatsApp account, and generate a **permanent token** with the permissions `whatsapp_business_messaging` and `whatsapp_business_management`. Treat this token like a password.
5. From the WhatsApp product's **API Setup** page copy the **Phone number ID** (a long number; it is not the phone number).

## 2. Create the seven message templates

WhatsApp only allows a business to start a conversation with a **pre-approved template**. In **WhatsApp Manager, Message templates, Create template**, create these with the **exact names** below. Language: **English**. Approval usually takes minutes to a day.

| Name | Category | Body text (variables in double braces) |
|---|---|---|
| `pulse_login_code` | **Authentication** | Choose the built-in authentication template with a **Copy code** button. Code expiry 10 minutes. |
| `pulse_points_update` | **Utility** | `Hello {{1}}, {{2}} earned {{3}} point(s) at The Seaside Schools for: {{4}}. Open PULSE to see the full record: {{5}}` |
| `pulse_school_notice` | **Utility** | `Hello {{1}}, new message from The Seaside Schools: {{2}}. Open PULSE to read it: {{3}}` |
| `pulse_confirm_request` | **Utility** | `Hello {{1}}, the school needs your confirmation: {{2}}. Please open PULSE and tap Confirm: {{3}}` |
| `pulse_school_message` | **Utility** | `Hello {{1}}, a message from {{2}} at The Seaside Schools: {{3}} Reply in PULSE: {{4}} Thank you.` |
| `pulse_assignment` | **Utility** | `Hello {{1}}, new assignment for {{2}}. {{3}}. {{4}} See it in PULSE: {{5}} Thank you.` |
| `pulse_daily_summary` | **Utility** | `Hello {{1}}, here is {{2}}'s summary from The Seaside Schools. {{3}} See it in PULSE: {{4}} Thank you.` |

When Meta asks for example values, use realistic ones, for example `Ngozi`, `Leo`, `5`, `Great homework`, `https://seaside-pulse.vercel.app`.

If you choose different template names, set the matching `WHATSAPP_TEMPLATE_*` variables (below).

## 3. Add these to the API service on Render (Environment)

Never put these in GitHub or in a chat.

| Variable | Value |
|---|---|
| `WHATSAPP_TOKEN` | the System User's permanent token |
| `WHATSAPP_PHONE_NUMBER_ID` | the Phone number ID from step 1 |
| `APP_URL` | your app address, for example `https://seaside-pulse.vercel.app` (it appears in the messages) |

Optional: `WHATSAPP_API_VERSION` (default `v23.0`), `WHATSAPP_TEMPLATE_LANG` (default `en`), `WHATSAPP_TEMPLATE_OTP`, `WHATSAPP_TEMPLATE_POINTS`, `WHATSAPP_TEMPLATE_NOTICE`, `WHATSAPP_TEMPLATE_CONFIRM`, `WHATSAPP_TEMPLATE_MESSAGE`, `WHATSAPP_TEMPLATE_ASSIGNMENT`, `WHATSAPP_TEMPLATE_SUMMARY`, `NOTIFY_QUIET_HOURS` (default `21-6`, meaning no routine alerts from 9 pm to 6 am Lagos time; `off` to disable), `NOTIFY_TIMEZONE` (default `Africa/Lagos`), `WHATSAPP_DAILY_CAP` (default `6` alerts per person per day).

Save; Render redeploys. Then open **Administration, WhatsApp alerts**: it should say WhatsApp is **connected**.

## 4. Add parents' numbers and record consent

Under **Administration, People, Parents**, add each parent with their phone number and tick *"This parent agreed to WhatsApp alerts"* only if they really did (for example on the admission form). Keep those forms. Parents can switch alerts off themselves at any time in the account menu, and can also be removed by the office.

A parent can then sign in with **Phone number**: they type their number, receive a code on WhatsApp, and enter it. Codes expire after 10 minutes, work once, are limited to 3 per number per 15 minutes, and are locked after 5 wrong guesses.

## What the system will and will not do

* It sends alerts only to parents who have a phone number **and** agreed to alerts, and only about their own family.
* Messages the office sends by WhatsApp and assignments include the text (up to about 600 characters). Anything longer is cut there and is complete in the app. Do not put sensitive details in a WhatsApp message.
* Routine alerts wait during quiet hours. Messages marked *critical* are sent at once.
* A parent with no WhatsApp cannot receive a code. They sign in with email and password (or the office gives them a temporary password).
* The daily summary is one message per parent per school day, and does not count towards the daily limit of alerts. It can be switched off for WhatsApp under **Administration, Settings**; the summary in the app and on the phone stays.
* Costs: Meta charges per template message (sign-in codes are billed as *authentication* messages). Check the current rates for Nigeria on Meta's WhatsApp pricing page and set a spending limit in your Meta billing settings before launch.
* Delivery receipts and replies from parents on WhatsApp are not handled yet; parents reply inside the app.
