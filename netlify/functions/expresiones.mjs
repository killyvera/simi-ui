// En hosting no hay biblioteca en disco: GET vacio y el cliente usa localStorage.
export default async (req) => req.method === 'GET'
  ? Response.json({ items: [] })
  : Response.json({ ok: false, error: 'solo desde el equipo local' }, { status: 403 });
