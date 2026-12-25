// A tiny Express-compatible router for the browser demo. It supports what
// backend/src/routes.js uses: app.use / app.get / app.post, path parameters,
// middleware chains, next(err), error handlers, and req/res helpers.
function compile(path) {
  const keys = [];
  const pattern = path.replace(/:([A-Za-z_]+)/g, (_, k) => {
    keys.push(k);
    return '([^/]+)';
  });
  return { regex: new RegExp(`^${pattern}/?$`), keys };
}

export function createApp() {
  const layers = [];

  const addRoute = (method, path, handlers) => {
    const { regex, keys } = compile(path);
    for (const fn of handlers) {
      layers.push({
        fn,
        match(req) {
          if (req.method !== method) return null;
          const m = regex.exec(req.path);
          if (!m) return null;
          return Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        },
      });
    }
  };

  const app = {
    use(first, ...rest) {
      const prefix = typeof first === 'string' ? first : '';
      const fns = typeof first === 'string' ? rest : [first, ...rest];
      for (const fn of fns) {
        layers.push({ fn, match: (req) => (req.path.startsWith(prefix) ? {} : null) });
      }
    },
    get: (path, ...handlers) => addRoute('GET', path, handlers),
    post: (path, ...handlers) => addRoute('POST', path, handlers),

    /** Run one request through the stack. Resolves with { status, data }. */
    handle({ method, url, headers = {}, body }) {
      return new Promise((resolve) => {
        const parsed = new URL(url, 'http://demo.local');
        const lowerHeaders = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
        const req = {
          method,
          path: parsed.pathname,
          query: Object.fromEntries(parsed.searchParams),
          body: body ?? {},
          params: {},
          get: (name) => lowerHeaders[name.toLowerCase()],
        };
        const res = {
          statusCode: 200,
          status(code) {
            this.statusCode = code;
            return this;
          },
          json(data) {
            resolve({ status: this.statusCode, data });
          },
        };
        let i = 0;
        const next = (err) => {
          while (i < layers.length) {
            const layer = layers[i++];
            const params = layer.match(req);
            if (!params) continue;
            const isErrorHandler = layer.fn.length === 4;
            if (!!err !== isErrorHandler) continue;
            req.params = params;
            try {
              return err ? layer.fn(err, req, res, next) : layer.fn(req, res, next);
            } catch (e) {
              err = e;
            }
          }
          resolve(err ? { status: 500, data: { error: err.message } } : { status: 404, data: { error: 'Not found.' } });
        };
        next();
      });
    },
  };
  return app;
}
