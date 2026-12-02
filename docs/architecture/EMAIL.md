# E-mail

What the store sends, how, and how to switch it on with Brevo.

## What is sent

| Kind | When | Category |
| --- | --- | --- |
| `verify_email` | customer sign-up, resend | security |
| `change_email` | a customer changes address (sent to the new one) | security |
| `reset_password` | customer "forgot password"; owner "forgot password" | security |
| `password_changed`, `password_reset`, `email_changed`, `google_linked`, `registration_attempt`, `account_deleted` | security notices | security |
| `welcome` | after verification | transactional |

Copy lives in code (`apps/api/src/modules/email/templates/messages.ts`) in
Arabic, French and English; Arabic renders right-to-left; unknown languages
fall back to Arabic. Every value is HTML-escaped. Marketing campaigns are not
sent from code (later phase).

## How it is sent

```
EmailService.send*()  ──►  notification_messages (outbox row, channel "email")
                                   │
EmailDispatcherService ◄───────────┘  every EMAIL_DISPATCH_INTERVAL_SECONDS
   claims due rows (FOR UPDATE SKIP LOCKED), renders, sends
                                   │
EmailTransport ──► LogEmailTransport (development) │ BrevoEmailTransport (production)
```

- Business code only queues: a provider outage never fails a sign-up or a
  reset; the message waits.
- Retries after 1, 5, 15 and 60 minutes; the 5th failure, or a final error
  (HTTP 4xx other than 429), marks the row `dead`.
- `rendered_body` holds the message parameters (the link) until the row is
  sent or dead, then it is blanked: no usable link stays in the database.
- Several API instances can dispatch at once (SKIP LOCKED); a row stuck in
  `sending` for 10 minutes is claimed again.
- Sent and dead rows are deleted after 30 days (maintenance job).
- The database runs in UTC (migration 0007): raw SQL time comparisons depend on it.

## Configuration

| Variable | Meaning |
| --- | --- |
| `EMAIL_TRANSPORT` | `log` (development: nothing leaves the machine; recipient, subject and links are logged) or `brevo`. Production refuses `log`. |
| `EMAIL_FROM` | `Name <address>`, e.g. `NUVORA <no-reply@mail.your-domain>` |
| `BREVO_API_KEY` | required with `brevo`; never committed |
| `PUBLIC_WEB_URL` | links in e-mails point here |
| `EMAIL_DISPATCH_INTERVAL_SECONDS` | 10 by default; 0 disables the schedule |

## Switching on Brevo

1. Create a Brevo account; in **Senders, domains & dedicated IPs → Domains**,
   add the sending domain (a subdomain such as `mail.your-domain` keeps its
   reputation separate from your main mail).
2. Add the DNS records Brevo gives you at your domain registrar: **SPF**
   (TXT), **DKIM** (TXT or CNAME) and **DMARC** (TXT, start with `p=none`).
   Wait until Brevo shows the domain as authenticated.
3. **SMTP & API → API keys**: create a key for NUVORA.
4. Set `EMAIL_TRANSPORT=brevo`, `EMAIL_FROM`, `BREVO_API_KEY` in the API's
   environment and restart it.
5. Sign up on the storefront with a real address and check the e-mail arrives
   (and is not in spam).

Bounce and complaint webhooks are not wired yet: Brevo's message id is stored
(`provider_message_id`) so they can be matched later.
