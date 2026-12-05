import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, Eye, GraduationCap, RefreshCw, TrendingUp } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { dashboardService } from '../services'
import { calculateFinalGrade } from '../utils/grades'
import { getRouteForRole } from '../utils/roleRoutes'

export default function StudentDashboard() {
  const { session, isAuthenticated, role } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const isPreviewRole = role === 'teacher' || role === 'admin'
  const selectedStudentIdFromUrl = isPreviewRole ? searchParams.get('studentId') || '' : ''

  const [selectedStudentId, setSelectedStudentId] = useState(selectedStudentIdFromUrl)
  const [availableStudents, setAvailableStudents] = useState([])
  const [studentProfile, setStudentProfile] = useState(null)
  const [courses, setCourses] = useState([])
  const [enrollments, setEnrollments] = useState([])
  const [initialLoading, setInitialLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  // Si la sesión se cierra, redirigimos automáticamente.
  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/login', { replace: true })
    }
  }, [isAuthenticated, navigate])

  const loadData = useCallback(
    async ({ studentId = selectedStudentId, initial = false, clearError = true } = {}) => {
      const accessToken = session?.access_token
      if (!accessToken) {
        if (initial) setInitialLoading(false)
        else setRefreshing(false)
        return
      }

      if (initial) setInitialLoading(true)
      else setRefreshing(true)

      if (clearError) {
        setError('')
      }

      try {
        const result = await dashboardService.getStudentDashboardData(
          accessToken,
          isPreviewRole && studentId ? studentId : null
        )

        setStudentProfile(result.profile)
        setCourses(result.courses)
        setEnrollments(result.enrollments)

        if (isPreviewRole) {
          setAvailableStudents(result.available_students || [])
          if (result.preview_student_id && result.preview_student_id !== studentId) {
            setSelectedStudentId(result.preview_student_id)
          }
        }
      } catch (fetchError) {
        setCourses([])
        setEnrollments([])
        setError(fetchError?.message || 'No se pudo cargar el tablero del estudiante.')
      } finally {
        if (initial) setInitialLoading(false)
        else setRefreshing(false)
      }
    },
    [isPreviewRole, selectedStudentId, session?.access_token]
  )

  useEffect(() => {
    const fallbackTimer = window.setTimeout(() => {
      setError((current) => current || 'La carga inicial del tablero tardó demasiado. Mostrando la vista disponible.')
      setInitialLoading(false)
    }, 12000)

    const timer = window.setTimeout(() => {
      void loadData({ studentId: selectedStudentId, initial: true })
    }, 0)

    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(fallbackTimer)
    }
  }, [loadData, selectedStudentId])

  const handleSelectPreviewStudent = (nextStudentId) => {
    setSelectedStudentId(nextStudentId)
    if (nextStudentId) {
      setSearchParams({ studentId: nextStudentId }, { replace: true })
    } else {
      setSearchParams({}, { replace: true })
    }
  }

  const refreshData = async () => {
    await loadData({ studentId: selectedStudentId, initial: false, clearError: false })
  }

  const stats = useMemo(() => {
    const averagePf =
      enrollments.length > 0
        ? enrollments.reduce((sum, enrollment) => sum + Number(enrollment.final_grade || 0), 0) / enrollments.length
        : 0

    return {
      courses: courses.length,
      enrollments: enrollments.length,
      averagePf,
    }
  }, [courses, enrollments])

  const sortedEnrollments = useMemo(() => {
    return [...enrollments].sort((a, b) => (a.course_title || '').localeCompare(b.course_title || ''))
  }, [enrollments])

  if (initialLoading) {
    return (
      <main className="flex w-full flex-1 flex-col gap-6">
        <section className="overflow-hidden rounded-[2rem] border border-[#ece8f6] bg-white shadow-2xl">
          <div className="flex flex-col gap-4 border-b border-[#ece8f6] px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <div className="h-4 w-24 animate-pulse rounded-full bg-[#f1ecfb]" />
              <div className="h-8 w-56 animate-pulse rounded-full bg-[#f1ecfb]" />
              <div className="h-4 w-80 animate-pulse rounded-full bg-[#f7f4fe]" />
            </div>
            <div className="h-11 w-28 animate-pulse rounded-2xl bg-[#f1ecfb]" />
          </div>
          <div className="grid gap-4 p-5 sm:p-6 md:grid-cols-3">
            {[...Array(3)].map((_, index) => (
              <div key={index} className="rounded-3xl border border-[#ece8f6] bg-[#f8faff] p-5">
                <div className="h-3 w-20 animate-pulse rounded-full bg-[#eee6fb]" />
                <div className="mt-4 h-8 w-16 animate-pulse rounded-full bg-[#eee6fb]" />
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-[2rem] border border-[#ece8f6] bg-white p-6 shadow-2xl">
          <div className="h-5 w-32 animate-pulse rounded-full bg-[#f1ecfb]" />
          <div className="mt-4 h-60 animate-pulse rounded-[1.5rem] bg-[#faf8ff]" />
        </section>
      </main>
    )
  }

  return (
    <main className="flex w-full flex-1 flex-col gap-6">
      {isPreviewRole && (
        <section className="flex flex-col gap-3 rounded-[1.5rem] border border-[#9d31ff]/25 bg-gradient-to-r from-[#9d31ff]/10 via-[#c438e2]/10 to-[#ff318c]/10 px-5 py-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#9d31ff] text-white shadow-sm">
              <Eye className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#9d31ff]">
                Modo vista previa • Estudiante
              </p>
              <p className="mt-0.5 text-sm text-slate-700">
                {availableStudents.length > 0
                  ? 'Estás viendo exactamente cómo visualiza su tablero el estudiante seleccionado.'
                  : 'Aún no hay estudiantes asignados para previsualizar. Mostrando vista vacía de alumno.'}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {availableStudents.length > 0 && (
              <select
                aria-label="Seleccionar estudiante a previsualizar"
                value={selectedStudentId}
                onChange={(e) => handleSelectPreviewStudent(e.target.value)}
                className="rounded-xl border border-[#ece8f6] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none focus:border-[#9d31ff]"
              >
                {availableStudents.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.full_name || student.email}
                    {student.grade_level ? ` (${student.grade_level})` : ''}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => navigate(getRouteForRole(role, true))}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver a mi panel
            </button>
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-[2rem] border border-[#ece8f6] bg-white shadow-2xl">
        <div className="flex flex-col gap-4 border-b border-[#ece8f6] px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-[#9d31ff]">
              {isPreviewRole ? 'Vista de Estudiante' : 'Estudiante'}
            </p>
            <h1 className="mt-2 text-3xl font-semibold text-slate-900">
              {isPreviewRole && studentProfile
                ? `Tablero de ${studentProfile.full_name || studentProfile.email}`
                : 'Mi tablero'}
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
              {isPreviewRole && studentProfile?.grade_level
                ? `Grado: ${studentProfile.grade_level} • Notas P1, P2, P3 y PF calculado automáticamente.`
                : 'Aquí puedes revisar tus cursos y ver tus notas P1, P2, P3 y PF calculado automáticamente.'}
            </p>
          </div>
          <button
            type="button"
            onClick={refreshData}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-2xl border border-[#ece8f6] bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-[#f8faff] disabled:cursor-not-allowed disabled:opacity-70"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Actualizando...' : 'Refrescar'}
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-5 rounded-2xl border border-[#ffd4e7] bg-[#fff5fb] px-4 py-3 text-sm text-[#9d31ff] sm:mx-6">
            {error}
          </div>
        )}

        <div className="grid gap-4 p-5 sm:p-6 md:grid-cols-3">
          <div className="rounded-3xl border border-[#ece8f6] bg-[#f8faff] p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Cursos</p>
                <div className="mt-2 text-3xl font-bold text-[#9d31ff]">{stats.courses}</div>
              </div>
              <div className="rounded-2xl bg-[#9d31ff]/10 p-3 text-[#9d31ff]">
                <BookOpen className="h-5 w-5" />
              </div>
            </div>
          </div>
          <div className="rounded-3xl border border-[#ece8f6] bg-[#f8faff] p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">Inscripciones</p>
                <div className="mt-2 text-3xl font-bold text-[#ff318c]">{stats.enrollments}</div>
              </div>
              <div className="rounded-2xl bg-[#ff318c]/10 p-3 text-[#ff318c]">
                <GraduationCap className="h-5 w-5" />
              </div>
            </div>
          </div>
          <div className="rounded-3xl border border-[#ece8f6] bg-[#f8faff] p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500">PF promedio</p>
                <div className="mt-2 text-3xl font-bold text-emerald-600">{stats.averagePf.toFixed(2)}</div>
              </div>
              <div className="rounded-2xl bg-emerald-500/10 p-3 text-emerald-600">
                <TrendingUp className="h-5 w-5" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-[2rem] border border-[#ece8f6] bg-white shadow-2xl">
        <div className="flex flex-col gap-3 border-b border-[#ece8f6] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {isPreviewRole ? 'Notas del estudiante' : 'Mis notas'}
            </h2>
            <p className="text-sm text-slate-500">Cada curso muestra P1, P2, P3 y PF.</p>
          </div>
        </div>

        <div className="divide-y divide-[#ece8f6]">
          {sortedEnrollments.length > 0 ? (
            sortedEnrollments.map((enrollment) => (
              <div key={`${enrollment.course_id}-${enrollment.student_id}`} className="px-5 py-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">{enrollment.course_title}</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      {enrollment.course_subject || 'Sin materia'}
                      {enrollment.course_grade_level ? ` • ${enrollment.course_grade_level}` : ''}
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-4">
                    <GradeCell label="P1" value={enrollment.note_1} />
                    <GradeCell label="P2" value={enrollment.note_2} />
                    <GradeCell label="P3" value={enrollment.note_3} />
                    <GradeCell
                      label="PF"
                      value={enrollment.final_grade ?? calculateFinalGrade(enrollment.note_1, enrollment.note_2, enrollment.note_3)}
                      highlighted
                    />
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="px-5 py-10 text-sm text-slate-500">
              {isPreviewRole
                ? 'Este estudiante aún no tiene cursos asignados con notas registradas.'
                : 'Aún no tienes cursos asignados con notas registradas.'}
            </div>
          )}
        </div>
      </section>
    </main>
  )
}

function GradeCell({ label, value, highlighted = false }) {
  return (
    <div className={`min-w-20 rounded-2xl border px-4 py-3 text-center ${highlighted ? 'border-emerald-200 bg-emerald-50' : 'border-[#ece8f6] bg-[#fafafa]'}`}>
      <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400">{label}</div>
      <div className={`mt-2 text-lg font-bold ${highlighted ? 'text-emerald-700' : 'text-slate-900'}`}>
        {Number(value ?? 0).toFixed(2)}
      </div>
    </div>
  )
}
