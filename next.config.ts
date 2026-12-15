import type { NextConfig } from "next";
import { fullSwitchRedirects } from "./lib/v2/full-switch";
import { isCalcAbLaunch, isHistoryCoursesLaunch, isWorldLaunch, worldLaunchRedirects, worldLaunchRewrites } from "./lib/v2/routes";

const nextConfig: NextConfig = {
  devIndicators: false,
  env: {
    GETA5_V2_WORLD_ROUTES: isWorldLaunch() ? "1" : "0",
    GETA5_V2_CALC_AB_ROUTES: isCalcAbLaunch() ? "1" : "0",
    GETA5_V2_HISTORY_COURSES_ROUTES: isHistoryCoursesLaunch() ? "1" : "0",
  },
  redirects: async () => [...fullSwitchRedirects(), ...worldLaunchRedirects()],
  rewrites: async () => ({ beforeFiles: worldLaunchRewrites(), afterFiles: [], fallback: [] }),
  outputFileTracingIncludes: {
    '/v2/**/*': ['./content/v2-study/**/*.json', './content/v2-study-archive/**/*.json'],
    '/v2/study/**/*': ['./content/v2-unit-guides/world/*.md'],
    '/v2/study/written/stimulus/**/*': ['./content/v2-study/{gov,apush}/frq-figures/*.png'],
    '/api/v2/progress/**/*': ['./content/v2-study/**/*.json', './content/v2-study-archive/**/*.json'],
    '/api/v2/classroom': ['./content/v2-study/**/*.json'],
    '/v2-assets/**/*': [
      './docs/design/system/*.css', './docs/design/system/*.js',
      './docs/design/system/panda-scenes/{pose-studies,static-states,completion-pose-studies}/**/*',
      './docs/design/{class-picker,teacher-flow-wireframe,screens}/**/*.{css,js,png,webp,jpg,jpeg,svg,avif,gif,woff2}',
    ],
  },
};

export default nextConfig;
