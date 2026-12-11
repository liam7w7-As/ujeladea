import { datosVigentes, rankingEtapa } from './etapas.js'

function posiciones(filas) {
  const elegibles = filas.filter(f => f.total !== null).sort((a,b) => b.total-a.total || a.nombre.localeCompare(b.nombre))
  let anterior = null, posicion = 0
  const posiciones = new Map()
  for (const [i,f] of elegibles.entries()) {
    if (anterior === null || Math.abs(f.total-anterior)>1e-9) posicion=i+1
    posiciones.set(f.id,posicion)
    anterior=f.total
  }
  return filas.map(f => ({...f,posicion:posiciones.get(f.id) ?? null})).sort((a,b) =>
    (a.posicion ?? Infinity)-(b.posicion ?? Infinity) || a.nombre.localeCompare(b.nombre))
}

export function prepararPremios(resumen, datos, etapa, exposiciones = {}) {
  const ranking = rankingEtapa(datos)
  const { sociedades } = calcularPremiacion(resumen, datos, etapa)
  const { participantes } = resumen.hebreos
  const ordenarHebreos = (a, b) => b.puntaje - a.puntaje || b.nota - a.nota
  const historicos = participantes.toSorted(ordenarHebreos)
  const corte = historicos[1]
  const empateHistorico = historicos.some((joven, i) => i > 0 && i <= 2 && ordenarHebreos(historicos[i - 1], joven) === 0)

  const etapas = [
    {
      nombre: 'Hebreos',
      avisos: [
        !resumen.validacion_pdf && 'Falta contrastar con el PDF original de Hebreos.',
        participantes.some(p => p.pendientes > 0) && 'Hay calificaciones históricas pendientes.',
        empateHistorico && 'Confirma el orden de los jóvenes empatados en el informe original de Hebreos.',
      ].filter(Boolean),
      jovenes: historicos.filter((j, i) => i < 2 || ordenarHebreos(j, corte) === 0).map((j, _, filas) => ({
        posicion: filas.findIndex(e => ordenarHebreos(j, e) === 0) + 1,
        nombre: j.nombre, detalle: j.sociedad, nota: j.nota, puntos: j.puntaje,
      })),
    },
    {
      nombre: 'Efesios',
      avisos: [
        etapa.estado !== 'cerrada' && 'La etapa todavía está abierta.',
        ranking.metricasGlobales.pendientes > 0 && 'Quedan respuestas por calificar.',
        ranking.provisional && etapa.estado === 'cerrada' && 'Hay resultados de sesiones por completar.',
      ].filter(Boolean),
      jovenes: (ranking.todosJovenes || []).filter(j => j.posicion <= 2).map(j => ({
        posicion: j.posicion, nombre: j.nombre, detalle: j.sociedad, nota: j.efectividad, puntos: j.puntaje,
      })),
    },
  ]
  const campeonas = sociedades.filter(s => s.posicion === 1)
  const avisos = [
    sociedades.some(s => s.motivo === 'Revisar varias sesiones históricas' || s.motivo === 'Hay calificaciones pendientes') && 'Hay resultados de sociedades por verificar antes de definir el primer lugar.',
    campeonas.length > 1 && 'Hay empate en el primer lugar del acumulado.',
  ].filter(Boolean)
  const notasExposicion = sociedades.filter(s => exposiciones[s.id] != null).map(s => ({ nombre: s.nombre, nota: exposiciones[s.id] }))
  return { etapas, campeonas, avisos, notasExposicion, provisional: avisos.length > 0 || etapas.some(e => e.avisos.length > 0) }
}

// Hebreos ya llega con su resultado V1 congelado. No se recalifica ni se redondea otra vez.
export function calcularPremiacion(resumen, datos, etapa) {
  datos = datosVigentes(datos)
  const ranking = rankingEtapa(datos)
  const anteriores = new Map()
  for (const h of resumen.hebreos.sociedades) {
    if (!anteriores.has(h.sociedadId)) anteriores.set(h.sociedadId,[])
    anteriores.get(h.sociedadId).push(h)
  }
  const actuales = new Map(ranking.rankingSociedades.map(s => [s.sociedadId,s]))
  const ids = new Set([...anteriores.keys(),...actuales.keys()])
  const sociedades = posiciones([...ids].map(id => {
    const fuentes = anteriores.get(id) || [], h=fuentes.length===1?fuentes[0]:null, e=actuales.get(id)
    const motivo = fuentes.length>1 ? 'Revisar varias sesiones históricas' : !h ? 'Sin resultado de Hebreos' :
      !e ? 'Sin resultado finalizado de Efesios' : h.pendientes || e.pendientesIA ? 'Hay calificaciones pendientes' : ''
    return {id,nombre:h?.sociedad || fuentes[0]?.sociedad || e?.sociedad || 'Sociedad',
      hebreos:h?.nota ?? null,efesios:e?.porcentaje ?? null,
      total:motivo?null:(h.nota+e.porcentaje)/2,motivo}
  }))
  const historicos = new Map(resumen.hebreos.participantes.map(p => [p.id,p]))
  const vinculos = new Map(resumen.vinculos.map(v => [v.efesios,v]))
  const notas = new Map((ranking.todosJovenes || []).map(p => [p.id,p]))
  const conPreguntas = new Set(datos.intento_preguntas.map(q => q.intento_id))
  const evaluados = new Set(datos.intentos.filter(i=>conPreguntas.has(i.id)).map(i=>i.participante_id))
  const individuales = posiciones(datos.participantes.filter(p=>evaluados.has(p.id)).map(p => {
    const v=vinculos.get(p.id),h=v?.hebreos?historicos.get(v.hebreos):null,e=notas.get(p.id)
    const motivo=!v?'Identidad entre etapas pendiente':!v.hebreos?'Participó solo en Efesios':
      !h?'Vinculación histórica inválida':!e?'Efesios todavía no finalizó':h.pendientes||e.pendientes?'Calificación pendiente':
        !h.puntajeMax?'Sin máximo histórico verificable':''
    return{id:p.id,nombre:p.nombre,sociedad:e?.sociedad || h?.sociedad || '',hebreos:h?.nota ?? null,
      efesios:e?.efectividad ?? null,total:motivo?null:(h.nota+e.efectividad)/2,motivo,vinculo:v || null}
  }))
  const pendientesIdentidad=individuales.filter(p=>!p.vinculo).length
  const avisos=[]
  if (!resumen.validacion_pdf) avisos.push('Falta contrastar Hebreos con el PDF de resultados original.')
  if (etapa.estado!=='cerrada' || ranking.provisional) avisos.push('Efesios sigue abierto o tiene resultados pendientes.')
  if (pendientesIdentidad) avisos.push(pendientesIdentidad+' identidades de Efesios requieren revisión.')
  if (sociedades.some(s=>s.motivo==='Revisar varias sesiones históricas' || s.motivo==='Hay calificaciones pendientes')) avisos.push('Hay resultados de sociedades que requieren revisión.')
  if (!sociedades.some(s=>s.total!==null)) avisos.push('Todavía no hay sociedades con resultados completos de ambas etapas.')
  return {sociedades,individuales,pendientesIdentidad,avisos,provisional:avisos.length>0}
}
