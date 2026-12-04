import type { MetadataRoute } from 'next'
import { getAllSubjects } from '@/utils/subjects'
import { isFullSwitch } from '@/lib/v2/full-switch'
import { usesCleanV2Routes } from '@/lib/v2/routes'
import { v2Courses } from '@/lib/v2/shell'

export default function sitemap(): MetadataRoute.Sitemap {
  const full = isFullSwitch()
  // The full switch redirects `/` and these courses' pages, so they leave the sitemap.
  const retired = new Set<string>(full ? v2Courses.map(course => course.legacy) : [])
  const subjects = getAllSubjects().filter(subject => !retired.has(subject.slug))
  const baseUrl = 'https://geta5.app'

  const staticPages: MetadataRoute.Sitemap = [
    { url: full ? `${baseUrl}/v2` : baseUrl, lastModified: new Date(), changeFrequency: 'weekly', priority: 1.0 },
  ]
  if (usesCleanV2Routes()) {
    staticPages.push({ url: `${baseUrl}/courses`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.9 })
  }
  if (full) {
    for (const page of ['ap-government/docs-cases', 'ap-comparative-government/countries']) {
      staticPages.push({ url: `${baseUrl}/${page}`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.8 })
    }
  }

  const subjectPages: MetadataRoute.Sitemap = subjects.flatMap(s => [
    { url: `${baseUrl}/${s.slug}`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.9 },
    { url: `${baseUrl}/${s.slug}/drills`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.8 },
    { url: `${baseUrl}/${s.slug}/practice`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.8 },
    { url: `${baseUrl}/${s.slug}/study-guide`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.8 },
  ])

  return [...staticPages, ...subjectPages]
}
