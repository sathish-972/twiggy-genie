# Five-minute live walkthrough

## Before screen sharing

Open the [storefront](https://twiggy-genie-gold-ten.vercel.app) in a fresh Chrome profile. Verify [health](https://twiggy-genie-gold-ten.vercel.app/api/health). Use a disposable test login in Bengaluru with a fictional default address, vegetarian diet, peanut avoidance, a ₹900 profile budget and an empty cart. Have a second signed-in test customer ready in a separate private context for the group segment. Use the same city, choose a common open restaurant and arrange a private invitation before sharing. Keep invitation URLs, cookies, credentials and the terminal off screen.

Open [MCP connection instructions](https://twiggy-genie-gold-ten.vercel.app/mcp-connect) and the [evaluation report](EVALUATION_REPORT.md) in separate tabs. Do a rehearsal with an additional test identity. Check model availability, browser microphone permissions and the presence of an eligible item whose delivered total for two fits the budget. Actual choices can vary. Never promise a particular dish.

## Run of show

| Clock | Action | Explain while it runs |
| --- | --- | --- |
| 0:00–0:30 | Show the home page, saved diet, allergen, city and meal suggestions. Point out actual weather only if returned. | “This is a simulated delivery service with 120 real dataset restaurants and 3,000 dishes in six cities. My preferences apply even when I forget to repeat them.” |
| 0:30–1:05 | Open Genie, start a new chat and send **Something nice**. Wait for the question. Answer **Show vegetarian Chinese dishes under ₹900, no peanuts**. | “This vague request used to return five arbitrary suggestions. I changed the agent to ask for one missing preference.” |
| 1:05–1:50 | Compare two recommendation cards by price and ETA. Open **View tool activity** below the cards and expand the search and menu traces. Choose an eligible option and use its add button. | “The same authenticated MCP tools are available to an external assistant. I can inspect which calls ran. The server checks the item again before it changes my cart.” |
| 1:50–2:25 | Send **Iski quantity do kar do, make it two**. Show the synchronized cart. Ask **Add chicken biryani**. Check that the vegetarian cart remains unchanged. | “This changes the quantity to two. The profile rule still applies to the next request.” A no-match message by itself cannot prove a backend diet rejection. Use the [security tests](SECURITY_AUDIT.md) for that evidence. |
| 2:25–3:15 | Use **Review with Genie** or ask to review the cart. Point out item count, tax, delivery, final price and the lack of a receipt. After reviewing, deliberately approve once. Show the resulting order and trace. | “The preview lives for five minutes. A changed basket needs another preview. Above ₹2,000 there is a second explicit approval. This test basket is below that threshold.” |
| 3:15–3:55 | Open the live order status. If cancellation is eligible, request cancellation in Genie and approve it. Show the status that the server actually returns. | “The simulator drives the lifecycle. Server-sent events carry updates to the UI.” If cancellation has closed, show the current state and the restriction. |
| 3:55–4:30 | Switch to the prepared group. Change the guest’s own quantity. Show both subtotals, the changing total and host-only review. | “Each member has their own food restrictions. Any edit invalidates the previous quote. Only the host can finalize it.” Leave the group unplaced. |
| 4:30–5:00 | Show the Connect page, the 33/40 result and the before-and-after evidence for #4. | “I measured all 40 official samples. The rerun completed 39 and met 33 goals. I kept impossible requests and the timeout in the denominator. Next I’d improve safe alternatives and device testing.” |

## Contingencies

- If a slow model consumes the time reserved for the next section, show the manual menu and server quote. Identify the fallback explicitly. Do not present a previous trace as a new response.
- If two portions exceed the cap, show the rejection, keep one portion and review that basket. Do not change the diet, allergen or budget to force a pass.
- If weather is unavailable, show the time-based suggestions and explain the fallback. If the group session disconnects, wait for a new event and confirm the same basket before editing again.
- End the screen share before signing out or revoking the invitation. Never open a real account's address, raw token response, browser storage or provider console on screen.

## Manual voice acceptance test

**Owner retest on the live site · PASS for voice input and output.** The owner confirmed audible Genie replies, Hands-free, Stop and Mute. Step 5 still needs a physical test. The automated Hindi checkout scenario used a simulated transcript. Repeat the checklist on any additional demonstration device.

1. On a desktop and a phone, note the browser, OS, input/output device and available voices. Use HTTPS, a quiet room and a test account. Enable output only with the tester's consent. Avoid personal speech, addresses and credentials. Browser recognition may use an external speech service.
2. Deny microphone permission on the first attempt. Confirm that typed chat remains usable and that no message or tool call was sent. Allow microphone access in site settings, reload and check start, stop and cancellation.
3. Select English. With **Hands-free** off, say “Show vegetarian Chinese dishes.” Verify the transcript is editable and no search runs before **Send**. Correct a word, send and press the speaker icon beside the reply. Enable **Auto-speak** for future replies.
4. Enable **Hands-free**. Repeat with Hindi **मुझे शाकाहारी खाना दिखाओ** and Hinglish **Mujhe veg khana dikhao**. Check each request sends once after listening ends. The mic should remain unavailable during playback. Try **Stop playback** and **Mute**.
5. Preview a low-value test basket. Say **हाँ**. Pause and verify there is no order or placement trace. Clear the draft once. Repeat and press **Send** intentionally. Expect one simulated receipt. A stale preview must require another review. A high-value exercise needs two separate approvals and a profile budget that permits the total.
6. Check an unsupported browser. Controls should be disabled with a text fallback. Switch output off and revoke the test permission. Record only the date, device/browser, language, expected behavior, observed behavior and result. Do not save audio or account identifiers.

## Submission text

The three lines below use 353 characters including two line breaks. Submit the [repository](https://github.com/sathish-972/twiggy-genie) and [storefront](https://twiggy-genie-gold-ten.vercel.app) links. The owner submits the form.

```text
Twiggy Genie lets people order by chat or voice from 120 restaurants across six Indian cities.
Gemini and external assistants use the same eight MCP tools. The backend checks diet, allergens and budget and requires explicit checkout approval.
Next I’d show when a little more time or budget would unlock a match while keeping dietary restrictions fixed.
```
