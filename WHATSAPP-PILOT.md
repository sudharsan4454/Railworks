# Railworks: WhatsApp Cloud API pilot

Use only the official Meta WhatsApp Business Platform and a dedicated test/business number. This pilot receives direct messages, not existing group messages, and sends no outbound WhatsApp messages. Staff can send or forward a bill plus caption directly to the number.

## Setup in an isolated test environment

1. Use a full checkout of the feature branch and Node 22.13+ (Node 24 is recommended for the tests). Install the original locked dependencies using the repository's npm workflow.
2. Apply the new additive D1 migration `drizzle/0003_whatsapp_inbox.sql` **only to the test database** using the repository's normal Sites migration flow. Use a separate R2 test bucket as well. Keep prior migrations immutable.
3. Create a WhatsApp Business Platform app at https://developers.facebook.com/ and configure the WhatsApp Cloud API. Use Meta's supplied test business phone number first; register permitted recipient numbers in the Meta app's API setup. No real railway expense data is needed.
4. Configure secrets on the server only (development .dev.vars, or the test environment's secret store). Do not commit secret values or paste them into a public repository.

| Environment variable | Value |
| --- | --- |
| WHATSAPP_VERIFY_TOKEN | Your generated random webhook verification token |
| WHATSAPP_APP_SECRET | The Meta app's App Secret, used for HMAC verification |
| WHATSAPP_ACCESS_TOKEN | Meta test access token, used to download media |
| WHATSAPP_PHONE_NUMBER_ID | The Meta business phone number ID, not the visible telephone number |
| WHATSAPP_GRAPH_VERSION | The supported Graph API version configured for your Meta app, format vN.N |

5. Set the callback URL to `https://<test-host>/api/whatsapp/webhook`. It must be an HTTPS endpoint reachable by Meta without a ChatGPT login; Meta verifies GET using the verification token and POST with the app secret signature. Subscribe the app to the WhatsApp Business Account and the `messages` webhook field.
6. **Test reachability before proceeding.** A private Sites deployment may block unauthenticated requests *before* the application route runs. If so, keep Railworks private; deploy only a separate narrowly scoped public webhook Worker using the same test D1/R2 bindings and `handleWebhook` helper. Do not change the Site audience to public or bypass the existing app login.
7. Sign in as owner. Choose the test work, open **WhatsApp inbox**, register a sender's name and mobile number (include country code, e.g. +91). In this pilot one phone number belongs to exactly one work; this mapping grants no website access.
8. From that registered phone, send a test message such as “Diesel paid ₹3,600” and a sample receipt photo or PDF (8 MB max) to the Meta test number. Refresh the inbox. For a photo/PDF use the attachment link to verify the original.
9. Click **Create expense entry**, select supplier invoice or outgoing payment, verify all required details including dates, amount, supplier, reference and purpose, then submit. The entry appears in the existing Review queue and remains excluded from financial totals until explicitly approved by the owner.
10. To verify deduplication, run the automated tests below. A real WhatsApp message sent twice intentionally receives two distinct WhatsApp message IDs; the finance duplicate reference guard prevents a second active entry with matching party and reference.

## Local automated test

```sh
node --test lib/whatsapp.test.mjs lib/domain.test.mjs
```

Tests use real SQLite with the repository migrations, an in-memory R2 adapter and simulated signed Meta messages and media responses. No actual Meta API, phone, production records, or external AI provider is accessed.

After installing the project's dependencies, also run:

```sh
npx tsc --noEmit
npm run lint
npm run build
```

Confirm the test Site/Worker passes the actual Meta verification handshake, receiving a text and media message end-to-end, before any production rollout. Keep the original private workspace's platform sharing and role restrictions unchanged.

## Pilot boundaries

- Only direct text, image (JPEG/PNG/WebP), and PDF messages to the configured business phone ID are supported. Registered senders are work-scoped. Unknown senders' content is ignored; disabling a sender prevents capture of new messages.
- Original accepted text/caption, sender and WhatsApp ID are retained; allowed original bill bytes are stored privately in R2 via the existing authenticated file API. Large/unsupported media is flagged. Transient media errors return a retryable webhook error; redelivery is idempotent. Review queue entries preserve the original source in their notes.
- Explicit INR amounts in text are only an unverified suggestion. No OCR or AI extraction of bill contents, automatic financial approval, payment execution, WhatsApp replies or group imports. An image-only bill requires manual verification. Separate text and image messages remain separate inbox items.
- Only the owner can register/deactivate contacts, view/dismiss WhatsApp messages, and create pending invoice/outgoing-payment entries. No staff financial data exposure. Ordinary billing/resource workflows are unchanged.
- This is a low-volume pilot. For production, add an asynchronous media-processing queue, monitored dead-letter/retry process, retention and deletion policy, pagination, and OCR only after choosing an approved data-processing provider. Show employees what project messages and bills will be stored and obtain appropriate notice/consent before onboarding. Use synthetic bills while testing.
- Meta's webhook signing and verification documentation: https://developers.facebook.com/docs/graph-api/webhooks/getting-started
- Official platform overview: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview
