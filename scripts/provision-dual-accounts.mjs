/**
 * Script sin dependencias externas para aprovisionar cuentas de Profesor y Estudiante
 * en Supabase Auth + public.profiles con app_metadata.role seguro.
 *
 * Uso (PowerShell):
 *   $env:SUPABASE_URL = "https://<project-ref>.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
 *   $env:TEACHER_EMAIL = "ajdelavalleo@tecnocomfenalco.edu.co"
 *   $env:STUDENT_EMAIL = "ajdelavalleo+alumno@tecnocomfenalco.edu.co"
 *   $env:FULL_NAME = "A. J. De La Valle"
 *   $env:INITIAL_PASSWORD = "CambiarEstaClave123!"
 *   node scripts/provision-dual-accounts.mjs
 */

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || ''

const TEACHER_EMAIL = (process.env.TEACHER_EMAIL || 'ajdelavalleo@tecnocomfenalco.edu.co').trim().toLowerCase()
const STUDENT_EMAIL = (process.env.STUDENT_EMAIL || 'ajdelavalleo+alumno@tecnocomfenalco.edu.co').trim().toLowerCase()
const FULL_NAME = (process.env.FULL_NAME || 'Docente Tecnocomfenalco').trim()
const INITIAL_PASSWORD = process.env.INITIAL_PASSWORD || ''
const TEACHER_GRADES = (
  process.env.TEACHER_GRADES ||
  'Sexto de bachillerato,Septimo de bachillerato,Octavo de bachillerato,Noveno de bachillerato,Decimo de bachillerato,Undecimo de bachillerato'
)
  .split(',')
  .map((g) => g.trim())
  .filter(Boolean)
const STUDENT_GRADE = (process.env.STUDENT_GRADE || 'Decimo de bachillerato').trim()

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Error: Define SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en las variables de entorno.')
  process.exit(1)
}

if (!INITIAL_PASSWORD || INITIAL_PASSWORD.length < 8) {
  console.error('Error: Define INITIAL_PASSWORD con al menos 8 caracteres.')
  process.exit(1)
}

if (TEACHER_EMAIL === STUDENT_EMAIL) {
  console.error('Error: TEACHER_EMAIL y STUDENT_EMAIL deben ser distintos (Supabase Auth exige correo único).')
  process.exit(1)
}

const headers = {
  apikey: SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
}

async function createAccount({ email, role, fullName, gradeLevel, assignedGradeLevels, createdBy }) {
  const authRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email,
      password: INITIAL_PASSWORD,
      email_confirm: true,
      app_metadata: { role },
      user_metadata: {
        full_name: fullName,
        role,
        ...(role === 'student' ? { grade_level: gradeLevel } : {}),
        ...(role === 'teacher' ? { assigned_grade_levels: assignedGradeLevels } : {}),
      },
    }),
  })

  const authJson = await authRes.json()
  if (!authRes.ok) {
    throw new Error(`Error creando ${role} (${email}): ${authJson?.msg || authJson?.message || JSON.stringify(authJson)}`)
  }

  const userId = authJson.id
  const profilePayload = {
    id: userId,
    email,
    full_name: fullName,
    role,
    created_by: role === 'student' ? createdBy || null : null,
    ...(role === 'student' ? { grade_level: gradeLevel } : {}),
    ...(role === 'teacher' ? { assigned_grade_levels: assignedGradeLevels } : {}),
  }

  const profileRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles?on_conflict=id`, {
    method: 'POST',
    headers: {
      ...headers,
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify(profilePayload),
  })

  if (!profileRes.ok) {
    const errText = await profileRes.text()
    throw new Error(`Usuario Auth creado (${userId}), pero falló perfil: ${errText}`)
  }

  return { id: userId, email, role }
}

async function main() {
  console.log(`Aprovisionando cuentas en ${SUPABASE_URL}...`)

  const teacher = await createAccount({
    email: TEACHER_EMAIL,
    role: 'teacher',
    fullName: `${FULL_NAME} (Profesor)`,
    assignedGradeLevels: TEACHER_GRADES,
  })
  console.log(`✅ Profesor creado: ${teacher.email} (${teacher.id})`)

  const student = await createAccount({
    email: STUDENT_EMAIL,
    role: 'student',
    fullName: `${FULL_NAME} (Estudiante)`,
    gradeLevel: STUDENT_GRADE,
    createdBy: teacher.id,
  })
  console.log(`✅ Estudiante creado: ${student.email} (${student.id}) — asignado al profesor ${teacher.id}`)
}

main().catch((err) => {
  console.error('❌', err.message)
  process.exit(1)
})
