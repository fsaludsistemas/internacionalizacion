import { useEffect, useMemo, useState } from 'react'
import { BarChart } from '@mui/x-charts/BarChart'
import { PieChart } from '@mui/x-charts/PieChart'
import { ComposableMap, Geographies, Geography } from 'react-simple-maps'
import { apiGetMobilityReport, isUnauthorizedError } from '../api/api'
import { useAuth } from '../context/AuthContext'

const geoUrl = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json'

const labels = {
  entrante: 'Movilidad entrante',
  saliente: 'Movilidad saliente',
  pregrado: 'Pregrado',
  posgrado: 'Posgrado',
  profesores: 'Profesores',
}

const countryAliases = {
  'estados unidos de america': 'United States of America',
  'estados unidos': 'United States of America',
  'reino unido': 'United Kingdom',
  'corea del sur': 'South Korea',
  'paises bajos': 'Netherlands',
  'rusia': 'Russia',
  'republica checa': 'Czechia',
  'bolivia': 'Bolivia',
  'venezuela': 'Venezuela',
}

const normalize = (value) => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase()

const formatValue = (value) => {
  const clean = String(value ?? '').trim()
  return clean || 'No informado'
}

const formatDate = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? formatValue(value) : date.toLocaleDateString('es-CO')
}

const countBy = (records, getKey) => {
  const counts = new Map()
  records.forEach((record) => {
    const key = formatValue(getKey(record))
    counts.set(key, (counts.get(key) ?? 0) + 1)
  })
  return [...counts.entries()].sort((a, b) => b[1] - a[1])
}

const getCountry = (record) => record.direction === 'entrante'
  ? record.originCountry
  : record.destinationCountry

const isValidMobilityRecord = (record) => Boolean(
  String(record?.id ?? '').trim() && (
    String(record?.name ?? '').trim() ||
    String(record?.startDate ?? '').trim() ||
    String(record?.homeProgram ?? '').trim() ||
    String(record?.program ?? '').trim() ||
    String(record?.originInstitution ?? '').trim() ||
    String(record?.destinationInstitution ?? '').trim()
  ),
)

const getGroup = (record) => {
  if (record.category === 'profesores') return record.school || record.department
  return record.direction === 'entrante'
    ? record.program || record.homeProgram
    : record.homeProgram || record.program
}

const getTableColumns = (direction, category) => {
  if (category === 'profesores') {
    return direction === 'entrante'
      ? [
          ['year', 'Año de inicio'], ['originInstitution', 'Universidad de procedencia'],
          ['originCountry', 'País de origen'], ['school', 'Escuela o dependencia'],
          ['program', 'Programa que recibe'], ['activity', 'Actividad'], ['status', 'Estado'],
        ]
      : [
          ['year', 'Año de inicio'], ['school', 'Escuela'], ['department', 'Departamento'],
          ['destinationCountry', 'País de destino'], ['cityDestination', 'Ciudad de destino'],
          ['activity', 'Actividad'], ['days', 'Días'], ['status', 'Estado'],
        ]
  }
  return direction === 'entrante'
    ? [
        ['year', 'Año de inicio'], ['originInstitution', 'Universidad de procedencia'],
        ['originCountry', 'País de origen'], ['homeProgram', 'Programa de origen'],
        ['program', 'Programa que recibe'], ['name', 'Nombre'],
        ['activity', 'Actividad o rotación'], ['financing', 'Financiamiento'], ['status', 'Estado'],
      ]
    : [
        ['year', 'Año de inicio'], ['destinationInstitution', 'Universidad receptora'],
        ['destinationCountry', 'País de destino'], ['cityDestination', 'Ciudad de destino'],
        ['homeProgram', 'Programa de origen'], ['program', 'Programa de destino'],
        ['name', 'Nombre'], ['activity', 'Actividad'],
        ['financing', 'Financiamiento'], ['status', 'Estado'],
      ]
}

const displayCell = (record, key) => {
  if (key === 'year') return record.startYear || record.sourceYear
  if (key === 'financing') return record.financing === null ? 'No informado' : record.financing ? 'Sí' : 'No'
  if (key === 'startDate') return formatDate(record.startDate)
  return formatValue(record[key])
}

const MobilityMap = ({ records }) => {
  const countryCounts = useMemo(() => {
    const entries = countBy(records.filter(isValidMobilityRecord), getCountry)
    return new Map(entries.map(([name, count]) => [normalize(name), count]))
  }, [records])
  const max = Math.max(...countryCounts.values(), 1)

  return (
    <div className="mobility-map" aria-label="Mapa de solicitudes por país">
      <ComposableMap projectionConfig={{ scale: 140 }}>
        <Geographies geography={geoUrl}>
          {({ geographies }) => geographies.map((geo) => {
            const mapName = geo.properties?.name || geo.properties?.NAME || geo.properties?.name_long || ''
            const key = normalize(countryAliases[normalize(mapName)] || mapName)
            const count = countryCounts.get(key) ?? 0
            const ratio = count / max
            const fill = !count
              ? '#f8eaea'
              : ratio > 0.66
                ? '#b71c1c'
                : ratio > 0.33
                  ? '#e57373'
                  : '#efb4b4'
            return (
              <Geography
                key={geo.rsmKey}
                geography={geo}
                fill={fill}
                stroke="#ffffff"
                strokeWidth={0.45}
                data-tooltip={`${mapName}: ${count} solicitud${count === 1 ? '' : 'es'}`}
                style={{
                  default: { fill, outline: 'none', stroke: '#fff', strokeWidth: 0.45 },
                  hover: { fill: '#8f1515', outline: 'none' },
                  pressed: { fill: '#8f1515', outline: 'none' },
                }}
              />
            )
          })}
        </Geographies>
      </ComposableMap>
      {records.length === 0 ? <p className="chart-empty">No hay datos para mostrar.</p> : null}
    </div>
  )
}

const MobilityReport = () => {
  const { auth, logout } = useAuth()
  const [data, setData] = useState({ years: [], records: [], missingConfiguration: [] })
  const [direction, setDirection] = useState('')
  const [category, setCategory] = useState('')
  const [year, setYear] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const pageSize = 10

  useEffect(() => {
    let active = true
    apiGetMobilityReport(auth.token)
      .then((payload) => {
        if (!active) return
        setData(payload)
        if (payload?.missingConfiguration?.length) {
          setError('Agrega los IDs de los Sheets de movilidad en el archivo de configuración del backend.')
        }
      })
      .catch((requestError) => {
        if (!active) return
        if (isUnauthorizedError(requestError)) {
          logout()
          return
        }
        setError(requestError?.response?.data?.message || 'No se pudo cargar el informe de movilidad.')
      })
      .finally(() => active && setLoading(false))
    return () => { active = false }
  }, [auth.token, logout])

  const selectedRecords = useMemo(() => data.records.filter((record) => (
    isValidMobilityRecord(record) && record.direction === direction && record.category === category
  )), [category, data.records, direction])

  const filteredRecords = useMemo(() => (
    year ? selectedRecords.filter((record) => String(record.sourceYear) === String(year)) : selectedRecords
  ), [selectedRecords, year])

  const years = useMemo(() => data.years.map(String), [data.years])
  const countryData = useMemo(() => countBy(filteredRecords, getCountry), [filteredRecords])
  const groupData = useMemo(() => countBy(filteredRecords, getGroup).slice(0, 8), [filteredRecords])
  const yearData = useMemo(() => countBy(selectedRecords, (record) => record.sourceYear).sort((a, b) => Number(a[0]) - Number(b[0])), [selectedRecords])
  const columns = useMemo(() => getTableColumns(direction, category), [category, direction])
  const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize))
  const pagedRecords = filteredRecords.slice((page - 1) * pageSize, page * pageSize)

  const selectCategory = (nextDirection, nextCategory) => {
    setDirection(nextDirection)
    setCategory(nextCategory)
    setYear('')
    setPage(1)
  }

  const handleYearChange = (event) => {
    setYear(event.target.value)
    setPage(1)
  }

  return (
    <section className="mobility-report">
      <div className="page-intro">
        <h2>Informe de movilidad internacional</h2>
        <p>Selecciona el tipo de movilidad para consultar sus indicadores.</p>
      </div>

      <div className="report-selector-grid">
        {['entrante', 'saliente'].map((nextDirection) => (
          <section className="report-selector-section" key={nextDirection}>
            <h3>{labels[nextDirection]}</h3>
            <div className="report-category-buttons">
              {['pregrado', 'posgrado', 'profesores'].map((nextCategory) => (
                <button
                  type="button"
                  key={nextCategory}
                  className={direction === nextDirection && category === nextCategory ? 'report-category-btn selected' : 'report-category-btn'}
                  onClick={() => selectCategory(nextDirection, nextCategory)}
                >
                  {labels[nextCategory]}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {loading ? <div className="page-state"><p>Cargando datos de movilidad...</p></div> : null}
      {error ? <p className="message error">{error}</p> : null}
      {!loading && direction && category ? (
        <>
          <div className="report-heading-row">
            <div>
              <p className="report-eyebrow">{labels[direction]}</p>
              <h3>{labels[category]}</h3>
            </div>
            <label className="report-year-filter" htmlFor="mobility-year">
              Año
              <select id="mobility-year" value={year} onChange={handleYearChange}>
                <option value="">Todos los años</option>
                {years.map((availableYear) => <option key={availableYear} value={availableYear}>{availableYear}</option>)}
              </select>
            </label>
          </div>

          <div className="report-stat-grid">
            <article className="report-stat"><span>Solicitudes</span><strong>{filteredRecords.length}</strong></article>
            <article className="report-stat"><span>Países</span><strong>{countryData.length}</strong></article>
            <article className="report-stat"><span>Programas / escuelas</span><strong>{groupData.length}</strong></article>
          </div>

          <article className="report-panel report-map-panel">
            <h3>Mapa de movilidad</h3>
            <MobilityMap records={filteredRecords} />
          </article>

          <div className="report-chart-grid">
            <article className="report-panel">
              <h3>{category === 'profesores' ? 'Solicitudes por escuela' : 'Solicitudes por programa'}</h3>
              {groupData.length ? (
                <div className="report-pie-layout">
                  <PieChart
                    width={360}
                    height={330}
                    series={[{ data: groupData.map(([label, value], index) => ({ id: index, value, label })) }]}
                    hideLegend
                  />
                  <div className="report-pie-legend">
                    {groupData.map(([label, value], index) => (
                      <div className="report-pie-legend-item" key={label}>
                        <span className="report-pie-swatch" style={{ backgroundColor: `hsl(${index * 43}, 65%, 45%)` }} />
                        <span>{label}</span>
                        <strong>{value}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              ) : <p className="chart-empty">No hay datos para mostrar.</p>}
            </article>
            <article className="report-panel report-year-panel">
              <h3>Solicitudes por año</h3>
              {yearData.length ? (
                <BarChart
                  height={300}
                  xAxis={[{ scaleType: 'band', data: yearData.map(([label]) => String(label)) }]}
                  series={[{ data: yearData.map(([, value]) => value), label: 'Solicitudes', color: '#b71c1c' }]}
                  yAxis={[{ min: 0, tickMinStep: 1 }]}
                  margin={{ left: 50, right: 20, top: 20, bottom: 40 }}
                />
              ) : <p className="chart-empty">No hay datos para mostrar.</p>}
            </article>
          </div>

          {year ? (
            <article className="report-panel report-table-panel">
              <h3>Detalle de solicitudes de {year}</h3>
              <div className="report-table-wrap">
                <table className="report-table">
                  <thead><tr>{columns.map(([, label]) => <th key={label}>{label}</th>)}</tr></thead>
                  <tbody>
                    {pagedRecords.map((record) => (
                      <tr key={record.id}>
                        {columns.map(([key]) => <td key={key}>{displayCell(record, key)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="report-pagination">
                <span>Mostrando {pagedRecords.length} de {filteredRecords.length}</span>
                <div>
                  <button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Anterior</button>
                  <span>Página {page} de {pageCount}</span>
                  <button type="button" disabled={page >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Siguiente</button>
                </div>
              </div>
            </article>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

export default MobilityReport
