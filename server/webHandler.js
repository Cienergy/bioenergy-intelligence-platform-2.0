/** Run a Node (req, res) API handler for the published host's web Request. */
export async function runNodeHandler(handler, request) {
  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const chunks = [];
  if (request.method !== "GET" && request.method !== "HEAD") {
    chunks.push(Buffer.from(await request.arrayBuffer()));
  }
  const req = {
    method: request.method,
    url: `${url.pathname}${url.search}`,
    headers,
    socket: { remoteAddress: "local" },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    },
  };
  const out = [];
  const res = {
    statusCode: 200,
    headers: new Headers(),
    setHeader(name, value) {
      const key = String(name);
      if (key.toLowerCase() === "set-cookie") this.headers.append(key, String(value));
      else this.headers.set(key, String(value));
    },
    end(chunk) {
      if (chunk != null) out.push(Buffer.from(chunk));
    },
  };
  await handler(req, res);
  return new Response(out.length ? Buffer.concat(out) : null, { status: res.statusCode, headers: res.headers });
}

export function nodeRequest(request) {
  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return { headers, method: request.method, url: request.url };
}
