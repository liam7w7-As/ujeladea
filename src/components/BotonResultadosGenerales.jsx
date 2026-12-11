import { useState } from 'react'
import { Download } from 'lucide-react'
import { cargarResumenEtapa } from '../lib/etapas'
import { supabase } from '../lib/supabase'

export default function BotonResultadosGenerales({ etapa, archivo }) {
  const [exportando, setExportando] = useState(false)
  const [error, setError] = useState('')

  async function exportar() {
    setError('')
    setExportando(true)
    try {
      const [datos, { generarInformeEtapaV2 }] = await Promise.all([
        cargarResumenEtapa(supabase, etapa, archivo), import('../lib/pdf-etapa'),
      ])
      await generarInformeEtapaV2({ datos, etapa, nombreArchivo: `Resultados_generales_${etapa.codigo}.pdf` })
    } catch (err) {
      setError('No se pudo generar el PDF. ' + err.message)
    } finally {
      setExportando(false)
    }
  }

  return <div>
    <button className="btn btn-secondary" disabled={exportando} onClick={exportar}>
      <Download size={17} />{exportando ? 'Preparando PDF…' : 'Resultados generales (PDF)'}
    </button>
    {error && <p className="alert alert-error" role="alert">{error}</p>}
  </div>
}
