import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'jsr:@supabase/supabase-js@2/cors'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })
}

type PreviewStudent = {
  id: string
  full_name: string | null
  email: string | null
  grade_level: string | null
}

async function getPreviewableStudents(
  adminClient: ReturnType<typeof createClient>,
  viewerId: string,
  viewerRole: string
): Promise<PreviewStudent[]> {
  if (viewerRole === 'admin') {
    const { data, error } = await adminClient
      .from('profiles')
      .select('id, full_name, email, grade_level')
      .eq('role', 'student')
      .order('full_name', { ascending: true })

    if (error) {
      throw new Error(error.message)
    }

    return data || []
  }

  if (viewerRole !== 'teacher') {
    return []
  }

  const studentMap = new Map<string, PreviewStudent>()

  const { data: createdStudents, error: createdError } = await adminClient
    .from('profiles')
    .select('id, full_name, email, grade_level')
    .eq('role', 'student')
    .eq('created_by', viewerId)
    .order('full_name', { ascending: true })

  if (createdError) {
    throw new Error(createdError.message)
  }

  ;(createdStudents || []).forEach((student) => {
    studentMap.set(student.id, student)
  })

  const { data: courses, error: coursesError } = await adminClient
    .from('courses')
    .select('id')
    .eq('teacher_id', viewerId)

  if (coursesError) {
    throw new Error(coursesError.message)
  }

  const courseIds = (courses || []).map((course) => course.id)
  if (courseIds.length > 0) {
    const { data: enrollments, error: enrollmentsError } = await adminClient
      .from('enrollments')
      .select('student_id')
      .in('course_id', courseIds)

    if (enrollmentsError) {
      throw new Error(enrollmentsError.message)
    }

    const missingIds = [...new Set((enrollments || []).map((entry) => entry.student_id).filter(Boolean))].filter(
      (id) => !studentMap.has(id)
    )

    if (missingIds.length > 0) {
      const { data: enrolledStudents, error: enrolledError } = await adminClient
        .from('profiles')
        .select('id, full_name, email, grade_level')
        .in('id', missingIds)
        .eq('role', 'student')

      if (enrolledError) {
        throw new Error(enrolledError.message)
      }

      ;(enrolledStudents || []).forEach((student) => {
        studentMap.set(student.id, student)
      })
    }
  }

  return Array.from(studentMap.values()).sort((left, right) =>
    (left.full_name || left.email || '').localeCompare(right.full_name || right.email || '', 'es')
  )
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return json({ error: 'Missing Authorization header' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const publishableKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !publishableKey) {
    return json({ error: 'Missing Supabase secrets' }, 500)
  }

  let body: { student_id?: string } = {}
  try {
    const text = await req.text()
    if (text) {
      body = JSON.parse(text)
    }
  } catch {
    body = {}
  }

  const callerClient = createClient(supabaseUrl, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: authHeader,
      },
    },
  })

  const { data: userData, error: userError } = await callerClient.auth.getUser()
  if (userError || !userData?.user) {
    return json({ error: 'Unauthorized' }, 401)
  }

  const { data: profileData } = await callerClient
    .from('profiles')
    .select('id, full_name, email, role, grade_level')
    .eq('id', userData.user.id)
    .maybeSingle()

  const callerRole = profileData?.role || userData.user.app_metadata?.role || 'student'
  const isPreviewCapable = callerRole === 'admin' || callerRole === 'teacher'

  // Preview mode ("Ver como estudiante") for teachers and admins
  if (isPreviewCapable) {
    if (!serviceRoleKey) {
      return json({ error: 'Missing SUPABASE_SERVICE_ROLE_KEY for student preview' }, 500)
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    let availableStudents: PreviewStudent[] = []
    try {
      availableStudents = await getPreviewableStudents(adminClient, userData.user.id, callerRole)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'No se pudieron cargar los estudiantes' }, 500)
    }

    const requestedStudentId = String(body?.student_id || '').trim()
    let targetStudent: PreviewStudent | null = null

    if (requestedStudentId) {
      targetStudent = availableStudents.find((student) => student.id === requestedStudentId) || null
      if (!targetStudent) {
        return json({ error: 'No tienes permiso para ver este estudiante' }, 403)
      }
    } else if (availableStudents.length > 0) {
      targetStudent = availableStudents[0]
    }

    if (!targetStudent) {
      return json({
        profile: null,
        courses: [],
        enrollments: [],
        preview_mode: true,
        preview_student_id: null,
        available_students: [],
      })
    }

    const [enrollmentsResult, gradesResult] = await Promise.all([
      adminClient
        .from('enrollments')
        .select('course_id, student_id, enrolled_at')
        .eq('student_id', targetStudent.id)
        .order('enrolled_at', { ascending: false }),
      adminClient
        .from('course_grades')
        .select('course_id, student_id, note_1, note_2, note_3, final_grade, updated_at')
        .eq('student_id', targetStudent.id),
    ])

    if (enrollmentsResult.error) {
      return json({ error: enrollmentsResult.error.message }, 500)
    }
    if (gradesResult.error) {
      return json({ error: gradesResult.error.message }, 500)
    }

    const enrolledCourseIds = [...new Set((enrollmentsResult.data || []).map((entry) => entry.course_id).filter(Boolean))]
    let coursesData: any[] = []
    if (enrolledCourseIds.length > 0) {
      const { data, error } = await adminClient
        .from('courses')
        .select('id, title, description, subject, grade_level, teacher_id, is_active, created_at')
        .in('id', enrolledCourseIds)
        .order('created_at', { ascending: false })

      if (error) {
        return json({ error: error.message }, 500)
      }
      coursesData = data || []
    }

    const courseMap = new Map(coursesData.map((course) => [course.id, course]))
    const gradeMap = new Map((gradesResult.data || []).map((gradeRow) => [gradeRow.course_id, gradeRow]))

    const enrollments = (enrollmentsResult.data || []).map((enrollment) => {
      const course = courseMap.get(enrollment.course_id)
      const gradeRow = gradeMap.get(enrollment.course_id)

      return {
        course_id: enrollment.course_id,
        student_id: enrollment.student_id,
        course_title: course?.title || 'Sin curso',
        course_subject: course?.subject || '',
        course_grade_level: course?.grade_level || '',
        note_1: gradeRow?.note_1 ?? null,
        note_2: gradeRow?.note_2 ?? null,
        note_3: gradeRow?.note_3 ?? null,
        final_grade: gradeRow?.final_grade ?? null,
        updated_at: gradeRow?.updated_at ?? null,
      }
    })

    return json({
      profile: {
        ...targetStudent,
        role: 'student',
      },
      courses: coursesData,
      enrollments,
      preview_mode: true,
      preview_student_id: targetStudent.id,
      available_students: availableStudents,
    })
  }

  // Standard student flow
  const profile = profileData || {
    id: userData.user.id,
    email: userData.user.email || '',
    full_name: userData.user.user_metadata?.full_name || userData.user.email || 'Usuario',
    role: 'student',
    grade_level: userData.user.user_metadata?.grade_level || null,
  }

  const [enrollmentsResult, coursesResult, gradesResult] = await Promise.all([
    callerClient
      .from('enrollments')
      .select('course_id, student_id, enrolled_at')
      .eq('student_id', userData.user.id)
      .order('enrolled_at', { ascending: false }),
    callerClient
      .from('courses')
      .select('id, title, description, subject, grade_level, teacher_id, is_active, created_at')
      .order('created_at', { ascending: false }),
    callerClient
      .from('course_grades')
      .select('course_id, student_id, note_1, note_2, note_3, final_grade, updated_at')
      .eq('student_id', userData.user.id),
  ])

  if (enrollmentsResult.error) {
    return json({ error: enrollmentsResult.error.message }, 500)
  }

  if (coursesResult.error) {
    return json({ error: coursesResult.error.message }, 500)
  }

  if (gradesResult.error) {
    return json({ error: gradesResult.error.message }, 500)
  }

  const courseMap = new Map((coursesResult.data || []).map((course) => [course.id, course]))
  const gradeMap = new Map((gradesResult.data || []).map((gradeRow) => [gradeRow.course_id, gradeRow]))

  const enrollments = (enrollmentsResult.data || []).map((enrollment) => {
    const course = courseMap.get(enrollment.course_id)
    const gradeRow = gradeMap.get(enrollment.course_id)

    return {
      course_id: enrollment.course_id,
      student_id: enrollment.student_id,
      course_title: course?.title || 'Sin curso',
      course_subject: course?.subject || '',
      course_grade_level: course?.grade_level || '',
      note_1: gradeRow?.note_1 ?? null,
      note_2: gradeRow?.note_2 ?? null,
      note_3: gradeRow?.note_3 ?? null,
      final_grade: gradeRow?.final_grade ?? null,
      updated_at: gradeRow?.updated_at ?? null,
    }
  })

  return json({
    profile,
    courses: (coursesResult.data || []).filter((course) =>
      (enrollmentsResult.data || []).some((enrollment) => enrollment.course_id === course.id)
    ),
    enrollments,
    preview_mode: false,
  })
})
