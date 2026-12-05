import { supabase } from '../lib/supabase'
import { withTimeout } from '../utils/withTimeout'

/**
 * Servicio centralizado para datos de paneles de control (Dashboards).
 */
export const dashboardService = {
  /**
   * Obtiene la información agregada para el panel del docente.
   */
  async getTeacherDashboardData(accessToken) {
    if (!accessToken) throw new Error('Se requiere token de autenticación')

    const { data, error } = await withTimeout(
      supabase.functions.invoke('teacher-dashboard-data', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }),
      10000,
      'La consulta del panel docente tardó demasiado.'
    )

    if (error) throw error
    return {
      courses: data?.courses || [],
      students: data?.students || [],
      enrollments: data?.enrollments || [],
    }
  },

  /**
   * Obtiene la información académica para el panel del estudiante.
   * Si el usuario es profesor o administrador, permite previsualizar un studentId específico.
   */
  async getStudentDashboardData(accessToken, studentId = null) {
    if (!accessToken) throw new Error('Se requiere token de autenticación')

    const { data, error } = await withTimeout(
      supabase.functions.invoke('student-dashboard-data', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: studentId ? { student_id: studentId } : {},
      }),
      30000,
      'La consulta del tablero de estudiante tardó demasiado.'
    )

    if (error) throw error
    if (data?.error) throw new Error(data.error)

    return {
      profile: data?.profile || null,
      courses: data?.courses || [],
      enrollments: data?.enrollments || [],
      preview_mode: Boolean(data?.preview_mode),
      preview_student_id: data?.preview_student_id || null,
      available_students: data?.available_students || [],
    }
  },
}
