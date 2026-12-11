import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { formatoNota } from './modelo-efesios.js'

export function crearPdfPremios(premios) {
  const doc = new jsPDF()
  const bordó = [143, 25, 55]
  const ancho = doc.internal.pageSize.getWidth()
  doc.setProperties({ title: 'Premiación final de las Olimpiadas Bíblicas', author: 'UJELADEA' })
  doc.setFillColor(...bordó)
  doc.rect(0, 0, ancho, 38, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('OLIMPIADAS BÍBLICAS UJELADEA', 16, 13)
  doc.setFontSize(19)
  doc.text('Premiación final', 16, 24)
  doc.setFontSize(9)
  doc.text(premios.provisional ? 'RESULTADOS PROVISIONALES' : 'HEBREOS Y EFESIOS', 16, 32)

  let y = 49
  function escribir(texto, { destacado = false } = {}) {
    doc.setFont('helvetica', destacado ? 'bold' : 'normal')
    doc.setTextColor(...(destacado ? bordó : [43, 37, 43]))
    doc.setFontSize(destacado ? 12 : 9)
    const lineas = doc.splitTextToSize(texto, ancho - 32)
    doc.text(lineas, 16, y)
    y += lineas.length * 4 + 3
  }

  function tabla(columnas, filas) {
    autoTable(doc, {
      startY: y, head: [columnas], body: filas, margin: { left: 16, right: 16, top: 16, bottom: 16 },
      styles: { fontSize: 9, cellPadding: 3.5 }, headStyles: { fillColor: bordó }, rowPageBreak: 'avoid',
    })
    y = doc.lastAutoTable.finalY + 12
  }

  escribir('Hebreos y Efesios aportan 50 % cada uno al promedio de premiación.')
  if (premios.avisos.length) {
    escribir('Estado de los resultados', { destacado: true })
    for (const aviso of premios.avisos) escribir(aviso)
  }
  escribir('Sociedad campeona del acumulado', { destacado: true })
  if (premios.campeonas.length) {
    tabla(['Sociedad', 'Hebreos / 100', 'Efesios / 100', 'Acumulado / 100'], premios.campeonas.map(s => [
      s.nombre, formatoNota(s.hebreos), formatoNota(s.efesios), formatoNota(s.total),
    ]))
  } else escribir('Todavía no hay una sociedad con resultados completos para el acumulado.')

  if (y + 56 > doc.internal.pageSize.getHeight() - 16) { doc.addPage(); y = 20 }
  escribir('Dos mejores jóvenes del acumulado', { destacado: true })
  if (premios.jovenes.length) tabla(['Puesto', 'Participante', 'Sociedad', 'Hebreos / 100', 'Efesios / 100', 'Acumulado / 100'], premios.jovenes.map(j => [
    String(j.posicion), j.nombre, j.sociedad, formatoNota(j.hebreos), formatoNota(j.efesios), formatoNota(j.total),
  ]))
  if (premios.jovenes.length < 2) escribir('Cupos individuales pendientes de confirmar: ' + (2 - premios.jovenes.length) + '.')
  if (y + 48 > doc.internal.pageSize.getHeight() - 16) { doc.addPage(); y = 20 }
  escribir('Puntuaciones de exposición', { destacado: true })
  escribir('Registro separado. La premiación de sociedades se calcula al 100 % con los exámenes.')
  if (premios.notasExposicion.length) tabla(['Sociedad', 'Puntos de exposición'], premios.notasExposicion.map(s => [s.nombre, String(s.nota)]))
  else escribir('Puntuaciones pendientes de registro.')
  return doc
}
