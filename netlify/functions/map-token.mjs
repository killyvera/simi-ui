// token PUBLICO de Mapbox (pk.) desde la variable de entorno MAPBOX_TOKEN
export default async () => Response.json({ token: process.env.MAPBOX_TOKEN || '' });
