# ai-portfolio-web

**Live demo: https://ai-portfolio-spx6.onrender.com**

A React front end for four AI systems built for banking use cases. Each page lets you use one system and
shows, step by step, what the backend did with your request.

| Page | Backend repo | What you can do |
|---|---|---|
| ReguLens | [regulens-rag](https://github.com/Softdev179/regulens-rag) | Ask policy questions and get answers with clickable citations; out-of-scope questions are refused; upload your own PDF |
| FraudStream | [fraudstream-kafka-ml](https://github.com/Softdev179/fraudstream-kafka-ml) | Run fraud scenarios (card testing, account takeover, a genuine trip) and see the 16 features, the score and the decision for every transaction |
| LLM Gateway | [spring-llm-gateway](https://github.com/Softdev179/spring-llm-gateway) | Send chat requests and watch routing, provider fallback, PII masking, rate limits, team permissions and cost tracking |
| story2case | [story2case-agent](https://github.com/Softdev179/story2case-agent) | Run a tool-calling agent on Azure DevOps-style stories (or one you write), then approve or reject what it sent for human review |

## How it fits together

```
 Browser ── React static site at https://ai-portfolio-spx6.onrender.com (Render, free, always on)
    │
    ├── ReguLens API      FastAPI, in-memory hybrid index, LLM via Groq free tier
    ├── FraudStream API   Spring Boot, XGBoost model in ONNX, REST profile (no Kafka on the free tier)
    ├── LLM Gateway       Spring Boot, routes: Groq gpt-oss-120b → Groq gpt-oss-20b → mock
    └── story2case API    FastAPI, tool-calling agent, SQLite, LLM via Groq free tier
```

Every backend is its own Render free web service, deployed from its own repo's `render.yaml`. They sleep
after 15 idle minutes; the site starts waking all four as soon as it loads and shows the status of each.

**No charges anywhere.** Render free plan, Groq free tier on an account with no card. When Groq's free
quota runs out, ReguLens and story2case answer with their offline models and the gateway falls through to
its mock provider. The UI shows which one answered.

## Run locally

```bash
npm install
# point at local backends (defaults are the Render URLs)
VITE_REGULENS_URL=http://localhost:8000 VITE_STORY2CASE_URL=http://localhost:8001 npm run dev
```

| Variable | Default |
|---|---|
| `VITE_REGULENS_URL` | https://regulens-rag.onrender.com |
| `VITE_FRAUD_URL` | https://fraudstream-scoring.onrender.com |
| `VITE_GATEWAY_URL` | https://spring-llm-gateway.onrender.com |
| `VITE_STORY2CASE_URL` | https://story2case-agent.onrender.com |
| `VITE_GATEWAY_PUBLIC_KEY`, `VITE_GATEWAY_RESTRICTED_KEY` | the public demo keys from the gateway's `render` profile |

The gateway keys are public on purpose: they belong to demo teams with small rate limits and budgets.

## Tests

- `npm test`: unit tests for header parsing, error messages and the fraud scenario builder (Vitest).
- `npx playwright test`: end-to-end tests that drive the built UI against real backends.
- CI (`.github/workflows/ci.yml`) builds the four backend Docker images from their repos, runs them with
  the same settings and 512 MB memory limit as Render, and runs the Playwright suite against them.

## Code layout

```
src/
  App.jsx              shell: project rail, page header, service status
  components.jsx       Trace (the step-by-step log), chips, score bar, status
  lib/api.js           service URLs, fetch helper, error normalisation
  lib/useService.js    wakes the free-tier services and tracks their status
  lib/fraud.js         card history and fraud scenarios
  lib/gateway.js       parses the gateway's X-Gateway-* headers
  panels/              one page per project
e2e/                   Playwright tests
```
