// Where each backend lives, and one fetch helper that turns every backend's error format
// into a readable message.

const env = import.meta.env ?? {};

export const SERVICES = {
  regulens: {
    name: 'ReguLens',
    blurb: 'Policy answers with citations',
    url: env.VITE_REGULENS_URL || 'https://regulens-rag.onrender.com',
    health: '/health',
    repo: 'https://github.com/Softdev179/regulens-rag',
    stack: 'Python, FastAPI, hybrid search, RAG',
  },
  fraud: {
    name: 'FraudStream',
    blurb: 'Real-time card fraud scoring',
    url: env.VITE_FRAUD_URL || 'https://fraudstream-scoring.onrender.com',
    health: '/actuator/health',
    repo: 'https://github.com/Softdev179/fraudstream-kafka-ml',
    stack: 'Java, Spring Boot, XGBoost, ONNX, Kafka',
  },
  gateway: {
    name: 'LLM Gateway',
    blurb: 'Routing, fallback, budgets',
    url: env.VITE_GATEWAY_URL || 'https://spring-llm-gateway.onrender.com',
    health: '/actuator/health',
    repo: 'https://github.com/Softdev179/spring-llm-gateway',
    stack: 'Java, Spring Boot, OpenAI-compatible API',
  },
  story: {
    name: 'story2case',
    blurb: 'Agent that turns stories into cases',
    url: env.VITE_STORY2CASE_URL || 'https://story2case-agent.onrender.com',
    health: '/health',
    repo: 'https://github.com/Softdev179/story2case-agent',
    stack: 'Python, tool-calling agent, MCP',
  },
};

export const GATEWAY_KEYS = {
  'public-demo': env.VITE_GATEWAY_PUBLIC_KEY || 'public-demo-key-0000000001',
  'restricted-demo': env.VITE_GATEWAY_RESTRICTED_KEY || 'restricted-demo-key-00000002',
};

/** Pulls a human-readable message out of FastAPI, Spring and OpenAI-style error bodies. */
export function errorMessage(status, data) {
  if (data && typeof data === 'object') {
    if (typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data.detail)) {
      return data.detail.map((d) => (typeof d === 'string' ? d : `${(d.loc || []).slice(1).join('.')}: ${d.msg}`)).join('; ');
    }
    if (data.error && typeof data.error === 'object' && data.error.message) return data.error.message;
    if (typeof data.error === 'string') return data.error;
    if (typeof data.message === 'string') return data.message;
  }
  if (typeof data === 'string' && data.trim()) return data.trim().slice(0, 300);
  if (status === 429) return 'Too many requests. Wait a minute and try again.';
  return `Request failed with HTTP ${status}.`;
}

/**
 * fetch with a timeout. Never throws for HTTP errors: returns {ok, status, data, headers, error}.
 * status 0 means the service could not be reached (asleep, network, CORS).
 */
export async function call(base, path, { method = 'GET', body, form, headers = {}, timeoutMs = 60000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const init = { method, headers: { ...headers }, signal: ctrl.signal };
    if (form) {
      init.body = form;
    } else if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(base + path, init);
    const text = await res.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON: keep the text */
    }
    return { ok: res.ok, status: res.status, data, headers: res.headers,
      error: res.ok ? null : errorMessage(res.status, data) };
  } catch (e) {
    const timedOut = e?.name === 'AbortError';
    return { ok: false, status: 0, data: null, headers: new Headers(),
      error: timedOut ? 'The service took too long to answer.' : 'Could not reach the service.' };
  } finally {
    clearTimeout(timer);
  }
}
