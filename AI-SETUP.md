# School AI Assistant setup

This feature adds:
- Public AI chat widget on the home page.
- Admin-only read-only AI assistant at /ai-assistant.html, protected by the existing School Office session.
- RAG retrieval over a curated public school knowledge base in functions/_lib/ai-knowledge.js.
- Intent routing to admission, fees/transport, parent support, notices/academics, school information, and admin specialist prompts.

## Required Cloudflare setup

1. Open Cloudflare Dashboard → Workers & Pages → skd-academy-dhawara.
2. Open Settings → Bindings → Add → Workers AI.
3. Set Variable name exactly to AI and save.
4. Repeat for Production and Preview if both should be tested.
5. Trigger a new deployment after adding the binding.

The Pages Function calls the Workers AI model @cf/meta/llama-3.1-8b-instruct. Cloudflare documents that Pages Functions can use Workers AI through a dashboard binding and that AI inference usage may incur charges. Review Cloudflare pricing/usage before enabling public traffic.

## Security scope

- Public chat can retrieve only the curated public knowledge in ai-knowledge.js.
- Admin mode requires the existing skd_admin_session cookie and same-origin POST.
- The first release is read-only: no student database query, marks, fee-status changes, PIN creation, report publication, or other write actions are exposed to the model.
- Do not add Aadhaar numbers, student marks, parent phone numbers, credentials, or private student records to the public knowledge file.

## Current RAG behavior

The initial retrieval stage ranks the curated knowledge chunks by keyword overlap, then supplies the most relevant chunks to the model. This is a lightweight retrieval-augmented generation implementation and does not require R2, Vectorize, a payment card, or a separate vendor API key. Semantic embeddings/Vectorize can be added later if desired.

## Smoke tests after binding and deployment

1. Open the public home page and ask: "कक्षा 5 की मासिक फीस कितनी है?" Expected: ₹450, with fee source.
2. Ask: "प्रवेश के लिए कौन से दस्तावेज चाहिए?" Expected: the five published admission items.
3. Ask about a current holiday/date not in the knowledge base. Expected: the assistant asks the parent to confirm with the school office, rather than inventing a date.
4. Open School Office, log in, then open Admin AI Assistant. Ask for admission/fee guidance.
5. Open /ai-assistant.html in a logged-out browser. Admin API must reject the request.

If the AI binding is absent, the API intentionally returns a setup-required message instead of pretending that the assistant is working.
