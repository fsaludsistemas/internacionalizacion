import ExcelJS from 'exceljs'

const HEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFB71C1C' },
}

const SUBHEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8EAEA' },
}

const HEADER_FONT = { bold: true, color: { argb: 'FFFFFFFF' } }
const TITLE_FONT = { bold: true, size: 14, color: { argb: 'FFB71C1C' } }
const SECTION_FONT = { bold: true, size: 11, color: { argb: 'FF2F2A2A' } }

const SVG_STYLE_PROPS = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'opacity',
  'color',
  'transform',
  'transform-origin',
  'font-family',
  'font-size',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'visibility',
  'display',
]

const inlineSvgStyles = (sourceRoot, targetRoot) => {
  const copyStyle = (src, dst) => {
    const computed = window.getComputedStyle(src)
    SVG_STYLE_PROPS.forEach((prop) => {
      const value = computed.getPropertyValue(prop)
      if (value) dst.style.setProperty(prop, value)
    })
  }

  copyStyle(sourceRoot, targetRoot)
  const sourceNodes = sourceRoot.querySelectorAll('*')
  const targetNodes = targetRoot.querySelectorAll('*')
  sourceNodes.forEach((srcNode, index) => {
    const dstNode = targetNodes[index]
    if (dstNode) copyStyle(srcNode, dstNode)
  })
}

const getLegendItems = (containerEl) => (
  Array.from(containerEl?.querySelectorAll('.report-pie-legend-item') || []).map((item) => {
    const swatch = item.querySelector('.report-pie-swatch')
    const spans = item.querySelectorAll('span')
    return {
      color: swatch ? window.getComputedStyle(swatch).backgroundColor : '#b71c1c',
      label: spans[1]?.textContent?.trim() || '',
      value: item.querySelector('strong')?.textContent?.trim() || '',
    }
  })
)

const drawPieLegend = (ctx, items, startX, legendWidth, startY) => {
  const rowHeight = 28
  ctx.textBaseline = 'middle'
  items.forEach((item, index) => {
    const y = startY + index * rowHeight
    ctx.fillStyle = item.color
    ctx.fillRect(startX, y - 6, 12, 12)

    ctx.font = 'bold 12px sans-serif'
    ctx.fillStyle = '#2f2a2a'
    const valueWidth = ctx.measureText(item.value).width
    ctx.fillText(item.value, startX + legendWidth - valueWidth, y)

    ctx.font = '12px sans-serif'
    ctx.fillStyle = '#444444'
    const maxLabelWidth = Math.max(40, legendWidth - valueWidth - 28)
    let label = item.label
    while (label.length > 3 && ctx.measureText(`${label}…`).width > maxLabelWidth) {
      label = label.slice(0, -1)
    }
    if (label !== item.label) label = `${label}…`
    ctx.fillText(label, startX + 18, y)
  })
}

const findChartSvg = (containerEl) => {
  const svgs = Array.from(containerEl?.querySelectorAll('svg') || [])
  if (!svgs.length) return null
  return svgs.sort((a, b) => {
    const rectA = a.getBoundingClientRect()
    const rectB = b.getBoundingClientRect()
    return (rectB.width * rectB.height) - (rectA.width * rectA.height)
  })[0]
}

const svgElementToPng = async (containerEl) => {
  const svg = findChartSvg(containerEl)
  if (!svg) return null

  const rect = svg.getBoundingClientRect()
  const svgWidth = Math.max(1, Math.round(rect.width || Number(svg.getAttribute('width')) || 600))
  const svgHeight = Math.max(1, Math.round(rect.height || Number(svg.getAttribute('height')) || 330))

  const cloned = svg.cloneNode(true)
  inlineSvgStyles(svg, cloned)
  cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  cloned.setAttribute('width', String(svgWidth))
  cloned.setAttribute('height', String(svgHeight))
  if (!cloned.getAttribute('viewBox')) {
    cloned.setAttribute('viewBox', `0 0 ${svgWidth} ${svgHeight}`)
  }

  const serialized = new XMLSerializer().serializeToString(cloned)
  const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)

  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = reject
      image.src = url
    })

    const legendItems = getLegendItems(containerEl)
    const legendWidth = legendItems.length ? 270 : 0
    const legendGap = legendItems.length ? 16 : 0
    const totalWidth = svgWidth + legendGap + legendWidth
    const totalHeight = Math.max(svgHeight, legendItems.length * 28 + 24)

    const scale = 2
    const canvas = document.createElement('canvas')
    canvas.width = totalWidth * scale
    canvas.height = totalHeight * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, Math.round((totalHeight - svgHeight) / 2), svgWidth, svgHeight)

    if (legendItems.length) {
      const legendHeight = legendItems.length * 28
      const startY = Math.max(18, Math.round((totalHeight - legendHeight) / 2) + 12)
      drawPieLegend(ctx, legendItems, svgWidth + legendGap, legendWidth - 8, startY)
    }

    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!pngBlob) return null

    return {
      buffer: await pngBlob.arrayBuffer(),
      width: totalWidth,
      height: totalHeight,
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

const styleSectionHeader = (row) => {
  row.font = SECTION_FONT
  row.eachCell((cell) => {
    cell.fill = SUBHEADER_FILL
  })
}

const addCountTable = (sheet, title, headers, rows) => {
  const titleRow = sheet.addRow([title])
  styleSectionHeader(titleRow)

  const headerRow = sheet.addRow(headers)
  headerRow.font = HEADER_FONT
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL
  })

  if (rows.length === 0) {
    sheet.addRow(['Sin datos', 0])
  } else {
    rows.forEach(([label, count]) => {
      sheet.addRow([label, count])
    })
  }
  sheet.addRow([])
}

export const exportMobilityToExcel = async ({
  direction,
  directionLabel,
  category,
  categoryLabel,
  program,
  periodLabel,
  fromYear,
  toYear,
  records,
  columns,
  displayCell,
  countryData,
  groupData,
  yearData,
  chartContainers,
}) => {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Sistema de Internacionalización'
  workbook.created = new Date()

  const summarySheet = workbook.addWorksheet('Resumen')
  summarySheet.columns = [
    { width: 34 },
    { width: 22 },
    { width: 6 },
    { width: 6 },
  ]

  const titleRow = summarySheet.addRow(['Informe de Movilidad Internacional'])
  titleRow.font = TITLE_FONT
  summarySheet.addRow([])

  const filtersHeader = summarySheet.addRow(['Filtros aplicados', 'Valor'])
  filtersHeader.font = HEADER_FONT
  filtersHeader.eachCell((cell) => {
    cell.fill = HEADER_FILL
  })

  summarySheet.addRow(['Tipo de movilidad', directionLabel])
  summarySheet.addRow(['Categoría', categoryLabel])
  summarySheet.addRow([category === 'profesores' ? 'Escuela / dependencia' : 'Programa', program || 'Todos'])
  summarySheet.addRow(['Periodo', periodLabel || 'Todos los años'])
  summarySheet.addRow([])

  const metricsHeader = summarySheet.addRow(['Indicadores', 'Total'])
  metricsHeader.font = HEADER_FONT
  metricsHeader.eachCell((cell) => {
    cell.fill = HEADER_FILL
  })
  summarySheet.addRow(['Solicitudes', records.length])
  summarySheet.addRow(['Países', countryData.length])
  summarySheet.addRow(['Programas / escuelas', groupData.length])
  summarySheet.addRow([])

  addCountTable(summarySheet, 'Solicitudes por país', ['País', 'Solicitudes'], countryData)
  addCountTable(
    summarySheet,
    category === 'profesores' ? 'Solicitudes por escuela' : 'Solicitudes por programa',
    [category === 'profesores' ? 'Escuela / dependencia' : 'Programa', 'Solicitudes'],
    groupData,
  )
  addCountTable(summarySheet, 'Solicitudes por año', ['Año', 'Solicitudes'], yearData)

  const capturedCharts = await Promise.all(
    chartContainers.map(async ({ title, element }) => {
      try {
        const png = await svgElementToPng(element)
        return png ? { title, ...png } : null
      } catch {
        return null
      }
    }),
  )

  let currentRow = 2
  const imageCol = 4
  capturedCharts.filter(Boolean).forEach((chart) => {
    const labelCell = summarySheet.getCell(currentRow, imageCol + 1)
    labelCell.value = chart.title
    labelCell.font = SECTION_FONT

    const targetWidth = 460
    const targetHeight = Math.round((chart.height / chart.width) * targetWidth)
    const imageId = workbook.addImage({
      buffer: chart.buffer,
      extension: 'png',
    })

    summarySheet.addImage(imageId, {
      tl: { col: imageCol, row: currentRow },
      ext: { width: targetWidth, height: targetHeight },
    })

    currentRow += Math.ceil(targetHeight / 20) + 3
  })

  const detailSheet = workbook.addWorksheet('Detalle')
  const headerRow = detailSheet.addRow(columns.map(([, label]) => label))
  headerRow.font = HEADER_FONT
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL
  })

  const maxLengths = columns.map(([, label]) => label.length)
  records.forEach((record) => {
    const values = columns.map(([key], index) => {
      const value = displayCell(record, key)
      const text = String(value ?? '')
      if (text.length > maxLengths[index]) maxLengths[index] = text.length
      return value
    })
    detailSheet.addRow(values)
  })

  detailSheet.columns = maxLengths.map((len) => ({
    width: Math.min(45, Math.max(14, len + 3)),
  }))

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const periodSuffix = fromYear || toYear ? `-${fromYear || 'inicio'}-${toYear || 'fin'}` : ''
  const link = document.createElement('a')
  link.href = url
  link.download = `movilidad-${direction}-${category}${periodSuffix}.xlsx`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
