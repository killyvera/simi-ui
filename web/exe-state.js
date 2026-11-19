// exe-state.js: estado único del modo ExE (qué periodo, diagnóstico, filtros y alcance se ven). Quien lo cambia llama a
// setExe({ ... }); quien pinta se suscribe con onExe(fn) y recibe (estado, claves que cambiaron).

const state = {
  periodo: null,        // AAAAMM; null = el último disponible
  periodos: [],         // catálogo del selector
  diagnostico: null,    // nombre exacto, como viene de la base
  diagnosticos: [],     // top del alcance (lista del panel y anterior / siguiente)
  sexo: null,           // HOMBRE | MUJER | INTERSEXUAL | null
  rangoEdad: null,      // 0-17 | 18-25 | 26-35 | 36-50 | 50+ | null
  estado: null,         // nombre canónico ('PUEBLA') o null = todo el país
  municipio: null,      // { cve, nombre } o null
  geoViz: 'municipios', // municipios | cp | unidad | calor (fases 3 y 4)
};
const subs = new Set();

export const getExe = () => state;

export function setExe(patch) {
  const changed = [];
  for (const [k, v] of Object.entries(patch)) if (state[k] !== v) { state[k] = v; changed.push(k); }
  if (changed.length) for (const fn of subs) fn(state, changed);
}

export function onExe(fn) { subs.add(fn); return () => subs.delete(fn); }

/** Filtros comunes de las consultas (los vacíos los omite exe-api.js). */
export const exeFiltros = () => ({ periodo: state.periodo, sexo: state.sexo, rango_edad: state.rangoEdad });
