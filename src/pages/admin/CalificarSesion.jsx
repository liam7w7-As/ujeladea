import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Brain, Check, Save } from 'lucide-react'
import { useEtapa } from '../../context/etapa-context'
import { supabase } from '../../lib/supabase'
import { cargarDatosSesion, datosVigentes, sesionConSociedad } from '../../lib/etapas'
import { criteriosRevision, validarPuntosRevision, pendientesParaCalificar } from '../../lib/revision-jurado'
import { solicitarSugerencia } from '../../lib/ai'
import DialogoEtapa from '../../components/DialogoEtapa'
import NavAdmin from '../../components/NavAdmin'

const POR_PAGINA = 20

function TarjetaCalificacion({ respuesta, propuesta, solicitar, guardar, lote }) {
  const { participante, pregunta, texto } = respuesta
  const criterios = criteriosRevision(pregunta)
  const [puntos, setPuntos] = useState(() => criterios.map(() => null))
  const [comentario, setComentario] = useState('')
  const [editando, setEditando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const envio = useRef(null)

  async function confirmar(valores, observacion) {
    if (guardando || lote || !validarPuntosRevision(valores, pregunta)) return
    const huella = JSON.stringify([valores, observacion])
    if (envio.current?.huella !== huella) envio.current = { huella, solicitud: crypto.randomUUID() }
    setGuardando(true)
    setError('')
    try {
      await guardar(respuesta, valores, observacion, envio.current.solicitud)
    } catch (err) {
      setError(err.message)
    } finally {
      setGuardando(false)
    }
  }

  const sugerencia = propuesta?.datos
  const generando = propuesta?.estado === 'cargando'
  const propuestaPuntos = sugerencia?.criterios.map(c => c.puntos)
  return <article className="card calificacion-tarjeta">
    <header className="calificacion-cabecera">
      <h2>{participante}</h2>
      <span>{pregunta.tipo === 'contexto' ? 'Contexto' : 'Respuesta abierta'} · {pregunta.maximo} puntos</span>
    </header>
    <div className="calificacion-contenido">
      <h3 className="revision-texto">{pregunta.texto}</h3>
      <details>
        <summary>Ver respuesta de referencia</summary>
        <p className="revision-texto">{pregunta.referencia}</p>
      </details>
      <div>
        <h4>Respuesta del joven</h4>
        <div className="jurado-texto revision-texto">{texto || 'Sin texto de respuesta.'}</div>
      </div>
      <div className="etapa-actions">
        <button className="btn btn-secondary" disabled={lote || generando || guardando || Boolean(sugerencia)} onClick={() => solicitar(respuesta)}><Brain size={16} />{generando ? 'Preparando propuesta…' : 'Pedir autocalificación'}</button>
        <button className="btn btn-secondary" disabled={guardando} onClick={() => setEditando(!editando)}>{editando ? 'Ocultar corrección manual' : 'Calificar manualmente'}</button>
      </div>
      {propuesta?.error && <p className="alert alert-error" role="alert">{propuesta.error}</p>}
      {sugerencia && <section className="jurado-propuesta">
        <h4>Propuesta de autocalificación · {sugerencia.puntaje} / {pregunta.maximo}</h4>
        <p>{sugerencia.justificacion}</p>
        <ul>{sugerencia.criterios.map(c => <li key={c.indice}>
          <strong>{criterios[c.indice - 1]?.criterio} · {c.puntos} pts</strong> {c.justificacion}
        </li>)}</ul>
        <div className="etapa-actions">
          <button className="btn btn-primary" disabled={guardando || lote} onClick={() => confirmar(propuestaPuntos, sugerencia.justificacion.slice(0, 1500))}><Check size={16} />Aceptar sugerencia</button>
          <button className="btn btn-secondary" disabled={guardando} onClick={() => { setPuntos(propuestaPuntos); setEditando(true) }}>Ajustar sugerencia</button>
        </div>
      </section>}
      {editando && <form onSubmit={e => { e.preventDefault(); void confirmar(puntos, comentario) }}>
        <fieldset className="jurado-criterios" disabled={guardando}>
          <legend>Calificación por criterio</legend>
          {criterios.map((criterio, i) => <label className="form-label" key={i}>{criterio.criterio}
            <select className="form-input" required value={puntos[i] ?? ''} onChange={e => setPuntos(actuales => actuales.map((n, j) => j === i ? (e.target.value === '' ? null : Number(e.target.value)) : n))}>
              <option value="">Elegir puntaje</option>
              {Array.from({ length: criterio.puntos + 1 }, (_, n) => <option key={n} value={n}>{n} / {criterio.puntos}</option>)}
            </select>
          </label>)}
          <label className="form-label">Observación del jurado<textarea className="form-input" rows={2} maxLength={1500} value={comentario} onChange={e => setComentario(e.target.value)} /></label>
          <button className="btn btn-primary" disabled={lote || !validarPuntosRevision(puntos, pregunta)}><Save size={16} />{guardando ? 'Guardando…' : 'Guardar calificación'}</button>
        </fieldset>
      </form>}
      {error && <p className="alert alert-error" role="alert">{error}</p>}
    </div>
  </article>
}

function CentroEvaluacion({ id, etapa }) {
  const [estado, setEstado] = useState({ respuestas: null, sociedad: '', error: '' })
  const [actualizacion, setActualizacion] = useState(0)
  const [pagina, setPagina] = useState(0)
  const [propuestas, setPropuestas] = useState({})
  const [confirmarLote, setConfirmarLote] = useState(false)
  const [lote, setLote] = useState(null)
  const [mensajeLote, setMensajeLote] = useState('')
  const [instancia] = useState(() => crypto.randomUUID())
  const activo = useRef(false)
  const solicitudes = useRef(new Set())

  useEffect(() => {
    activo.current = true
    return () => { activo.current = false }
  }, [])

  useEffect(() => {
    let vigente = true
    cargarDatosSesion(supabase, etapa, id).then(datos => {
      const sesion = sesionConSociedad(datos, id)
      if (sesion.estado !== 'finalizado') throw new Error('Finaliza la sesión para empezar a calificar.')
      if (vigente) setEstado({ respuestas: pendientesParaCalificar(datosVigentes(datos)), sociedad: sesion.sociedades?.nombre || 'Sociedad', error: '' })
    }).catch(error => { if (vigente) setEstado({ respuestas: null, sociedad: '', error: error.message }) })
    return () => { vigente = false }
  }, [etapa, id, actualizacion])

  const { respuestas, error, sociedad } = estado
  const paginas = Math.max(1, Math.ceil((respuestas?.length || 0) / POR_PAGINA))
  const actual = Math.min(pagina, paginas - 1)
  const porSugerir = (respuestas || []).filter(r => !propuestas[r.id]?.datos && propuestas[r.id]?.estado !== 'cargando')

  async function sugerir(respuesta) {
    if (solicitudes.current.has(respuesta.id)) return false
    solicitudes.current.add(respuesta.id)
    setPropuestas(prev => ({ ...prev, [respuesta.id]: { estado: 'cargando' } }))
    try {
      const datos = await solicitarSugerencia(supabase, respuesta.id)
      if (datos.respuesta_id !== respuesta.id || datos.revision !== respuesta.revision) throw new Error('La respuesta cambió. Actualiza la lista.')
      if (activo.current) setPropuestas(prev => ({ ...prev, [respuesta.id]: { datos } }))
      return true
    } catch (err) {
      if (activo.current) setPropuestas(prev => ({ ...prev, [respuesta.id]: { error: err.message } }))
      return false
    } finally {
      solicitudes.current.delete(respuesta.id)
    }
  }

  async function sugerirTodas() {
    const cola = porSugerir
    setConfirmarLote(false)
    setMensajeLote('')
    for (const [i, respuesta] of cola.entries()) {
      if (!activo.current) return
      setLote({ actual: i + 1, total: cola.length })
      if (!await sugerir(respuesta)) {
        if (activo.current) setMensajeLote('Se detuvo la autocalificación. Revisa el mensaje en la respuesta correspondiente.')
        break
      }
    }
    if (activo.current) setLote(null)
  }

  async function guardar(respuesta, puntos, comentario, solicitud) {
    const { error } = await supabase.rpc('admin_revision_tarjeta_guardar', {
      p_sesion: id, p_etapa: etapa.id, p_respuesta: respuesta.id, p_instancia: instancia,
      p_revision: respuesta.revision, p_puntos: puntos, p_comentario: comentario, p_solicitud: solicitud,
    })
    if (error) throw error
    setEstado(prev => ({ ...prev, respuestas: prev.respuestas?.filter(r => r.id !== respuesta.id) }))
  }

  return <><NavAdmin /><main className="admin-content calificacion-centro">
    <header className="etapa-heading"><div>
      <p className="eyebrow">{etapa.libro}</p><h1>Centro de Evaluación</h1>
      {sociedad && <p>{sociedad} · {respuestas.length} respuestas pendientes</p>}
    </div><Link className="btn btn-secondary" to={'/admin/sesion/' + id + '/resultados'}>Volver a resultados</Link></header>
    {error && <p className="alert alert-error" role="alert">{error}</p>}
    {!error && !respuestas && <p role="status">Cargando respuestas…</p>}
    {(error || respuestas) && <div className="etapa-actions">
      {respuestas?.length > 0 && <button className="btn btn-primary" disabled={Boolean(lote) || !porSugerir.length || Object.values(propuestas).some(p => p.estado === 'cargando')} onClick={() => setConfirmarLote(true)}>
        <Brain size={16} />{lote ? 'Preparando ' + lote.actual + ' / ' + lote.total : 'Pedir autocalificación para todas'}
      </button>}
      <button className="btn btn-secondary" disabled={Boolean(lote)} onClick={() => { setPropuestas({}); setMensajeLote(''); setActualizacion(n => n + 1) }}>Actualizar</button>
    </div>}
    {mensajeLote && <p role="status">{mensajeLote}</p>}
    {respuestas?.length === 0 && <section className="card etapa-empty"><h2>Todo calificado</h2><p>Esta sesión no tiene respuestas pendientes.</p></section>}
    <div className="calificacion-lista">{respuestas?.slice(actual * POR_PAGINA, (actual + 1) * POR_PAGINA).map(r => <TarjetaCalificacion
      key={r.id + ':' + r.revision} respuesta={r} propuesta={propuestas[r.id]} solicitar={sugerir} guardar={guardar} lote={Boolean(lote)}
    />)}</div>
    {paginas > 1 && <nav className="etapa-actions" aria-label="Páginas de respuestas">
      <button className="btn btn-secondary" disabled={actual === 0} onClick={() => setPagina(actual - 1)}>Anterior</button>
      <span>Página {actual + 1} de {paginas}</span>
      <button className="btn btn-secondary" disabled={actual + 1 === paginas} onClick={() => setPagina(actual + 1)}>Siguiente</button>
    </nav>}
    {confirmarLote && <DialogoEtapa onClose={() => setConfirmarLote(false)}>
      <h2 id="confirmar-etapa-titulo">Pedir autocalificación</h2>
      <p>Se prepararán propuestas para {porSugerir.length} respuestas de esta sesión. Podrás revisarlas y confirmar cada nota.</p>
      <div className="etapa-actions">
        <button className="btn btn-secondary" onClick={() => setConfirmarLote(false)}>Cancelar</button>
        <button className="btn btn-primary" onClick={sugerirTodas}>Preparar propuestas</button>
      </div>
    </DialogoEtapa>}
  </main></>
}

export default function CalificarSesion() {
  const { id } = useParams()
  const { etapa } = useEtapa()
  return <CentroEvaluacion key={etapa.id + ':' + id} id={id} etapa={etapa} />
}
