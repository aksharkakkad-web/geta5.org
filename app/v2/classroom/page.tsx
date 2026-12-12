import ClassroomWorkspace from '@/components/v2/classroom/ClassroomWorkspace'

export default async function ClassroomPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const single = (name: string) => typeof params[name] === 'string' ? params[name] : undefined
  return <ClassroomWorkspace
    teacherView={params.teacher === '1'}
    setup={single('setup')}
    join={params.join === '1'}
    builder={params.new === '1'}
    published={params.published === '1'}
    period={single('period')}
    report={single('report')}
    overview={single('overview')}
    edit={single('edit')}
    work={single('work')}
  />
}
