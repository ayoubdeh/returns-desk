# Returns Desk

**Policy-checked return and refund triage for e-commerce support teams, inside Jira.**

Returns Desk is a Forge app for Jira and Jira Service Management. It reads a customer's return request, checks it against your store's return policy, and drafts the reply in the customer's language. Nothing reaches the customer until a person reviews it.

Built for Codegeist 2026, in the *Apps for Business Teams* category.

**Demo video (3:39):** https://youtu.be/0qu2GXQVoEc

## The problem

We run Wurket, an online marketplace for beauty and health products in Morocco. Customers ask for returns in French, Arabic, Darija or English, usually by message, and usually with half the facts missing. To answer each one, an agent has to:

- find the order and the delivery date, and count the days left in the return window
- remember that opened cosmetics can't be returned for hygiene reasons, unless the item is faulty
- ask for a photo when an item arrived damaged
- work out the refund: is the delivery fee refunded? is return shipping deducted?
- escalate large refunds to a manager
- write a polite reply in the right language.

Doing this by hand is slow, and the same case can get different answers from different agents.

## What Returns Desk does

| Surface | What it does |
|---|---|
| **Issue panel** | Shows the verdict for the ticket (Eligible, Not eligible, Needs info, Needs manager), the days left in the return window, and the refund. Every check comes with the policy clause behind it. Agents can correct the facts, preview the reply in English, French or Arabic, and record a decision. |
| **Rovo agent** | "Triage the return request in this ticket." The agent reads the customer's message in any of these languages and extracts the facts: order number, delivery date (it works out dates like "3 days ago"), category, reason, condition, price and language. It saves them, explains the result with policy clauses, and writes a personalised reply in the customer's language. |
| **Atlassian MCP tools** | The same five actions are exposed through `rovo:mcp`, so any MCP-compatible AI client can triage returns with the same rules. |
| **Returns queue** (project page) | Lists every triaged case with its verdict, refund and days left, the most urgent first. It uses a JQL-indexed issue property. |
| **Policy admin page** | Admins set the return windows, fees, escalation threshold, and which categories can be returned once opened. |

### Design principles

- **The rules decide, the model doesn't.** Eligibility and refund amounts come from a deterministic policy engine (`src/policy.js`, unit-tested). The language model only extracts facts and writes the wording. It is told to never promise an amount the engine didn't compute.
- **Human in the loop.** Recording a decision adds a label and an internal note: the policy reasoning plus the reply draft. Nothing is sent to the customer automatically. A decision that goes against the policy check is allowed, but it is flagged as an override.
- **No external services.** It runs on Atlassian. Cases are stored as issue entity properties and the policy in Forge storage. Every Jira call is `asUser()`, so Jira's own permissions apply.
- **Multilingual by default.** Reply templates in English, French and Arabic give a correct starting point even without AI.

## Architecture

```
manifest.yml
  rovo:agent  returns-desk-agent  ── prompt: resource/agent/prompt.txt
  rovo:mcp    returns-desk-mcp    ── tools = the 5 actions below
  action      get-return-policy | get-return-case | save-return-facts | record-return-decision | list-return-cases
  jira:issuePanel   (UI Kit)  src/frontend/panel.jsx
  jira:projectPage  (UI Kit)  src/frontend/queue.jsx
  jira:adminPage    (UI Kit)  src/frontend/admin.jsx
  jira:entityProperty  indexes returnsDeskCase.verdict / decisionStatus / windowEndsOn / refundTotal for JQL

src/policy.js     policy engine: windows, hygiene rule, evidence, refund, escalation (pure JS, tested)
src/templates.js  EN / FR / AR reply drafts per verdict
src/service.js    shared logic used by the panel, the agent and the MCP tools
src/jira.js       Jira REST: issue, entity property, internal comments, labels, JQL search
src/app.js        resolver + action handlers
```

## Install and try it

1. Install the app with the installation link. Use a site with Jira Service Management, and Rovo for the agent part.
2. Open any service request (or any Jira issue), click the **Returns Desk** button under the summary, and the panel appears.
3. Click **Triage with Rovo**. The Returns Desk agent opens in Rovo chat and triages the ticket. Confirm the "Save return facts" step when Rovo asks.
4. Look at the panel's tabs: *Policy check*, *Return facts*, *Reply & decision* and *Activity*. Try **Approve** or **Request info**: a label and an internal note are added to the ticket.
5. In the project sidebar, open **Returns queue**.
6. Jira admins: go to **Settings → Apps → Returns Desk policy** to change the rules.

Try a ticket description like this:

> Bonjour, j'ai reçu ma commande WK-20418 il y a 3 jours : un sérum vitamine C à 189 MAD. Je ne l'ai pas ouvert, mais finalement je n'en ai plus besoin. Est-ce que je peux le retourner ? Salma

Expected result: eligible, refund 154 MAD (189 minus 35 return shipping), with a French reply.

## Development

```bash
npm install
npm test                 # policy engine unit tests
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

## License

MIT
