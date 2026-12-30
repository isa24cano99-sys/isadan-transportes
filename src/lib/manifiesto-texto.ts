// Parser del texto crudo pegado desde el portal de manifiestos (alternativa al PDF).
//
// El portal entrega hasta TRES bloques concatenados:
//   A) encabezado del manifiesto ("Manifiesto de Carga <PLACA>", Origen, Destino, Empresa,
//      Conductor, Radicado, Manifiesto, Fecha viaje, Valor Viaje, Cumplido…)
//   B) remesa ("REMESA:", "Producto:", "Cantidad:", CARGUE / DESCARGUE con tiempos)
//   C) cumplido ("CUMPLIDO MANIFIESTO DE CARGA": Fecha Cumplido, Valor a Pagar, Anticipo,
//      Retenciones, Saldo)
// Pueden venir en cualquier orden y/o incompletos, con las etiquetas en línea propia (formato
// actual) o pegadas al valor sin saltos ("Radicado121827336", formato viejo).
//
// Estrategia: (1) partir el texto en secciones por sus marcadores; (2) dentro de cada sección
// ubicar cada etiqueta (con sus variantes de redacción) y tomar como valor el texto entre el
// fin de la etiqueta y el inicio de la siguiente etiqueta CONOCIDA de esa sección. Así un
// cambio de redacción de una etiqueta ("Fecha acepta" vs "Fecha aceptación", "Retención
// Fuente" vs "Retención en la Fuente") ya no contamina el valor de la etiqueta anterior.

type Etiqueta = { re: RegExp; key: string | null }
const E = (src: string, key: string | null): Etiqueta => ({ re: new RegExp(src, 'i'), key })

// Etiquetas por sección. key=null → frontera/encabezado que solo sirve para cortar el valor anterior.
const SECCION_A: Etiqueta[] = [
  E('Manifiesto\\s+de\\s+Carga', 'placa'),
  E('Origen', 'origen'),
  E('Destino', 'destino'),
  E('Empresa', 'empresa'),
  E('Id\\.?\\s*Conductor|C[eé]dula\\s+Conductor|Documento\\s+Conductor', 'conductor_id'),
  E('(?<!Id\\.?\\s*)(?<!C[eé]dula\\s+)(?<!Documento\\s+)Conductor', 'conductor'),
  E('Radicado', 'radicado'),
  E('Manifiesto(?!\\s+de\\s+Carga)', 'manifiesto'),
  E('Fecha\\s*viaje', 'fecha_viaje'),
  E('Valor\\s*Viaje', 'valor_viaje'),
  E('Fecha\\s*acepta[a-záéíóúñ]*', 'fecha_aceptacion'),
  E('Cumplido', 'cumplido'),
  E('Ver\\s+detalle(?:\\s+y\\s+Aprobar)?', null),
]

const SECCION_B: Etiqueta[] = [
  E('REMESA\\s*:?', 'remesa'),
  E('Producto\\s*:?', 'producto'),
  E('Cantidad\\s*:?', 'cantidad'),
  E('DESCARGUE', null),
  E('CARGUE', null),
  // bordes por si el bloque C (formato viejo, sin encabezado) quedó pegado a continuación
  E('Manifiesto', null), E('Fecha\\s*Viaje', null), E('Fecha\\s*Cumplido', null),
]

const SECCION_C: Etiqueta[] = [
  E('CUMPLIDO\\s+MANIFIESTO(?:\\s+DE\\s+CARGA)?', null),
  E('Manifiesto', null),
  E('Fecha\\s*Viaje', null),
  E('Fecha\\s*Cumplido', 'fecha_cumplido'),
  E('Valor\\s*Viaje', 'valor_viaje_c'),
  E('(?:Valor\\s*)?Adicional\\s+por\\s+Tiempos(?:\\s+Log[ií]sticos)?', 'valor_adicional'),
  E('(?:Valor\\s*a\\s*)?Disminuir\\s+por\\s+Tiempos(?:\\s+Log[ií]sticos)?', 'valor_disminuir'),
  E('Valor\\s*a\\s*Pagar', 'valor_a_pagar'),
  E('Valor\\s*Anticipo', 'valor_anticipo'),
  E('Retenci[oó]n\\s*(?:en\\s*la\\s*)?Fuente', 'reten_fuente'),
  E('Retenci[oó]n\\s*(?:de\\s*)?ICA', 'reten_ica'),
  E('Saldo\\s*a\\s*Pagar', 'saldo_pagar'),
]

// Marcadores que abren cada sección dentro del texto completo.
const MARCA_A = /(?<!CUMPLIDO\s+)Manifiesto\s+de\s+Carga/i
const MARCA_B = /REMESA\s*:|Producto\s*:/i
const MARCA_C = /CUMPLIDO\s+MANIFIESTO|Fecha\s*Cumplido/i

// Extrae { clave: valor } de UNA sección: primera aparición de cada etiqueta, ordenadas por
// posición; el valor llega hasta el inicio de la siguiente etiqueta encontrada.
function extraerSeccion(texto: string, etiquetas: Etiqueta[]): Record<string, string> {
  const halladas: { start: number; end: number; key: string | null }[] = []
  for (const { re, key } of etiquetas) {
    const m = re.exec(texto)
    if (m) halladas.push({ start: m.index, end: m.index + m[0].length, key })
  }
  halladas.sort((a, b) => a.start - b.start || b.end - a.end)
  // descartar etiquetas que quedaron DENTRO de otra ya aceptada (p. ej. "Manifiesto" dentro de
  // "CUMPLIDO MANIFIESTO DE CARGA")
  const aceptadas: typeof halladas = []
  for (const h of halladas) {
    const prev = aceptadas[aceptadas.length - 1]
    if (prev && h.start < prev.end) continue
    aceptadas.push(h)
  }
  const out: Record<string, string> = {}
  aceptadas.forEach((h, i) => {
    if (!h.key) return
    const fin = i + 1 < aceptadas.length ? aceptadas[i + 1].start : texto.length
    const v = texto.slice(h.end, fin).trim()
    if (v) out[h.key] = v
  })
  return out
}

export type ManifiestoTexto = {
  placa: string | null
  producto: string | null
  remesa: string | null
  cantidad_kg: number | null
  origen: string | null
  destino: string | null
  empresa: string | null
  conductor_doc: string | null
  conductor_nombre: string | null
  radicado: string | null
  manifiesto: string | null
  fecha_viaje: string | null
  valor_viaje: string | null
  fecha_aceptacion: string | null
  cumplido: string | null
  fecha_cumplido: string | null
  valor_adicional: string | null
  valor_disminuir: string | null
  valor_a_pagar: string | null
  valor_anticipo: string | null
  reten_fuente: string | null
  reten_ica: string | null
  saldo_pagar: string | null
}

// Convierte 'DD/MM/YYYY' (formato del portal) a ISO 'YYYY-MM-DD'. Devuelve null si no
// tiene esa forma exacta — no inventa ni corrige fechas raras (ej. la de aceptación de
// prueba que a veces trae el portal). Se ignora cualquier hora pegada al final.
export function fechaPortalToISO(raw: string | null): string | null {
  if (!raw) return null
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (!m) return null
  const [, d, mo, y] = m
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
}

// Convierte '4,715,000' / '6.120.000' → número. Toma SOLO el primer número del texto (con
// sus separadores de miles) y se niega a interpretar si hay más de uno (valor contaminado):
// antes se concatenaban todos los dígitos y salían flete/anticipo absurdos.
export function valorPortalToNumber(raw: string | null): number | null {
  if (!raw) return null
  const m = raw.trim().match(/^\$?\s*(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?(?!\d)/)
  if (!m) return null
  const n = Number(m[1].replace(/[.,]/g, ''))
  return Number.isFinite(n) ? n : null
}

// '34.000 Kilogramos' → 34000 · '34.5 Toneladas' no se interpreta (solo kilogramos).
function cantidadAKg(raw: string | null): number | null {
  if (!raw) return null
  const m = raw.match(/(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(?:kilogramos?|kg)\b/i)
  if (!m) return null
  const n = Number(m[1].replace(/[.,]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

export function parseManifiestoTexto(texto: string): ManifiestoTexto {
  // 1) partir en secciones por posición de sus marcadores (en cualquier orden). Lo que
  //    quede antes del primer marcador se toma como bloque A (formato viejo sin encabezado).
  const marcas: { tipo: 'A' | 'B' | 'C'; i: number }[] = []
  for (const [tipo, re] of [['A', MARCA_A], ['B', MARCA_B], ['C', MARCA_C]] as const) {
    const i = texto.search(re)
    if (i >= 0) marcas.push({ tipo, i })
  }
  marcas.sort((x, y) => x.i - y.i)

  const partes: Record<'A' | 'B' | 'C', string> = { A: '', B: '', C: '' }
  if (!marcas.length || (marcas[0].i > 0 && marcas[0].tipo !== 'A')) {
    // texto inicial sin marcador → bloque A
    partes.A = texto.slice(0, marcas.length ? marcas[0].i : texto.length)
  }
  marcas.forEach((m, k) => {
    const fin = k + 1 < marcas.length ? marcas[k + 1].i : texto.length
    partes[m.tipo] += texto.slice(m.i, fin)
  })
  const textoA = partes.A, textoB = partes.B, textoC = partes.C

  const a = extraerSeccion(textoA, SECCION_A)
  const b = extraerSeccion(textoB, SECCION_B)
  const c = extraerSeccion(textoC, SECCION_C)

  // 2) conductor: la cédula puede venir en "Id Conductor" o pegada al nombre ("1020485007 NOMBRE")
  let conductor_doc: string | null = null
  let conductor_nombre: string | null = null
  const idTxt = (a.conductor_id ?? '').match(/\d{6,12}/)?.[0] ?? null
  const nomRaw = (a.conductor ?? '').replace(/\s+/g, ' ').trim()
  const pegado = nomRaw.match(/^(\d{6,12})\s+(.+)$/)
  if (pegado) { conductor_doc = pegado[1]; conductor_nombre = pegado[2].trim() }
  else { conductor_doc = idTxt; conductor_nombre = nomRaw || null }

  // 3) placa: solo el patrón de placa del valor capturado (el valor autodelimita)
  const placaMatch = (a.placa ?? '').match(/[A-Z]{2,4}\d{3,4}/i)
  const limpio = (v: string | undefined) => (v ? v.replace(/\s+/g, ' ').trim() : null) || null

  return {
    placa: placaMatch ? placaMatch[0].toUpperCase() : null,
    producto: limpio((b.producto ?? '').split('\n')[0]),
    remesa: limpio((b.remesa ?? '').split('\n')[0]),
    cantidad_kg: cantidadAKg(b.cantidad ?? null),
    origen: limpio(a.origen),
    destino: limpio(a.destino),
    empresa: limpio(a.empresa),
    conductor_doc,
    conductor_nombre,
    radicado: limpio(a.radicado),
    manifiesto: limpio(a.manifiesto),
    fecha_viaje: limpio(a.fecha_viaje),
    valor_viaje: limpio(a.valor_viaje) ?? limpio(c.valor_viaje_c),
    // solo fecha(+hora): el valor puede arrastrar texto si el portal agrega etiquetas nuevas
    fecha_aceptacion: a.fecha_aceptacion?.match(/\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2})?/)?.[0] ?? null,
    cumplido: limpio((a.cumplido ?? '').split('\n')[0]),
    fecha_cumplido: limpio(c.fecha_cumplido),
    valor_adicional: limpio(c.valor_adicional),
    valor_disminuir: limpio(c.valor_disminuir),
    valor_a_pagar: limpio(c.valor_a_pagar),
    valor_anticipo: limpio(c.valor_anticipo),
    reten_fuente: limpio(c.reten_fuente),
    reten_ica: limpio(c.reten_ica),
    saldo_pagar: limpio(c.saldo_pagar),
  }
}

// Bloque de texto legible con los campos que NO tienen columna en trips, para guardar en
// notes. Las RETENCIONES van primero y marcadas — bajo régimen SIMPLE ISADAN no debería
// ser sujeto de retención en la fuente ni de ICA (salvo pagos laborales); si un cliente
// las está aplicando, esto es evidencia visible del posible cobro indebido a auditar.
export function construirNotasExtra(m: ManifiestoTexto): string {
  const lineas: string[] = []
  const ret: string[] = []
  if (m.reten_fuente && valorPortalToNumber(m.reten_fuente)) ret.push(`Retención en la Fuente: ${m.reten_fuente}`)
  if (m.reten_ica && valorPortalToNumber(m.reten_ica)) ret.push(`Retención de ICA: ${m.reten_ica}`)
  if (ret.length) {
    lineas.push('⚠ RETENCIONES APLICADAS POR EL CLIENTE (revisar bajo régimen SIMPLE):')
    lineas.push(...ret.map(r => `  ${r}`))
  }
  const otros: [string, string | null][] = [
    ['Valor Adicional Tiempos Logísticos', m.valor_adicional],
    ['Valor a Disminuir Tiempos Logísticos', m.valor_disminuir],
    ['Valor a Pagar', m.valor_a_pagar],
    ['Saldo a Pagar', m.saldo_pagar],
    ['Cumplido', m.cumplido],
    ['Fecha aceptación', m.fecha_aceptacion],
  ]
  const otrosPresentes = otros.filter(([, v]) => v)
  if (otrosPresentes.length) {
    lineas.push('Datos del manifiesto (portal):')
    lineas.push(...otrosPresentes.map(([k, v]) => `  ${k}: ${v}`))
  }
  if (m.remesa) lineas.push(`REMESA: ${m.remesa}`)
  return lineas.join('\n')
}
