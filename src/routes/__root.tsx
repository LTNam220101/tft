import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
} from '@tanstack/react-router'
import * as React from 'react'
import type { QueryClient } from '@tanstack/react-query'
import appCss from '~/styles/app.css?url'
import hextechOverlayCss from '~/hextechOverlay/hextechOverlay.css?url'
import { SpeedInsights } from '@vercel/speed-insights/react';
import {
  HeaderHextechButton,
  HextechOverlayProvider,
} from '~/hextechOverlay/HextechOverlaySystem';

// const PLATFORMS = [
//   { value: "vn2", label: "VN" },
//   { value: "na1", label: "NA" },
//   { value: "euw1", label: "EUW" },
//   { value: "kr", label: "KR" },
//   { value: "sg2", label: "SG" },
//   { value: "jp1", label: "JP" },
//   { value: "br1", label: "BR" },
//   { value: "eun1", label: "EUNE" },
// ] as const;

const SITE_URL = 'https://tflext.gnoulman.com'
const SITE_NAME = 'T-Flex-T'
const DEFAULT_DESCRIPTION = 'TFT team composition optimizer and builder — find trait synergies, build your own comp, and analyze your match history.'
const DEFAULT_OG_IMAGE = `${SITE_URL}/og-image.png`

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient
}>()({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: SITE_NAME,
      },
      {
        name: 'description',
        content: DEFAULT_DESCRIPTION,
      },
      {
        name: 'robots',
        content: 'index, follow',
      },
      {
        name: 'theme-color',
        content: '#07070c',
      },
      // Open Graph
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: SITE_NAME },
      { property: 'og:title', content: SITE_NAME },
      { property: 'og:description', content: DEFAULT_DESCRIPTION },
      { property: 'og:image', content: DEFAULT_OG_IMAGE },
      { property: 'og:url', content: SITE_URL },
      // Twitter
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: SITE_NAME },
      { name: 'twitter:description', content: DEFAULT_DESCRIPTION },
      { name: 'twitter:image', content: DEFAULT_OG_IMAGE },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'stylesheet', href: hextechOverlayCss },
      { rel: 'canonical', href: SITE_URL },
      {
        rel: 'apple-touch-icon',
        sizes: '180x180',
        href: '/apple-touch-icon.png',
      },
      {
        rel: 'icon',
        type: 'image/png',
        sizes: '32x32',
        href: '/favicon-32x32.png',
      },
      {
        rel: 'icon',
        type: 'image/png',
        sizes: '16x16',
        href: '/favicon-16x16.png',
      },
      { rel: 'manifest', href: '/site.webmanifest', color: '#fffff' },
      { rel: 'icon', href: '/favicon.ico' },
    ],
    scripts: [
      {
        type: 'application/ld+json',
        children: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: SITE_NAME,
          url: SITE_URL,
          description: DEFAULT_DESCRIPTION,
        }),
      },
    ],
  }),
  notFoundComponent: () => <div>Route not found</div>,
  component: RootComponent,
})

function RootComponent() {
  return (
    <RootDocument>
      <Outlet />
    </RootDocument>
  )
}

function NavHeader() {
  // const [searchInput, setSearchInput] = React.useState("");
  // const [platform, setPlatform] = React.useState("vn2");

  // const handleSearch = (e: React.FormEvent) => {
  //   e.preventDefault();
  //   const hashIdx = searchInput.indexOf("#");
  //   if (hashIdx < 1) return;
  //   const name = searchInput.slice(0, hashIdx).trim();
  //   const tag = searchInput.slice(hashIdx + 1).trim();
  //   if (!name || !tag) return;
  //   window.location.href = `/player/${encodeURIComponent(name)}/${encodeURIComponent(tag)}?platform=${encodeURIComponent(platform)}`;
  // };

  return (
    <header className="sticky top-0 z-50 border-b border-white/5 bg-[#07070c]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:flex-nowrap">
        <Link to="/" className="text-xl font-black tracking-tight text-amber-400 shrink-0">
          T-Flex-T
        </Link>
        <nav className="order-last flex basis-full flex-wrap items-center lg:order-none lg:ml-4 lg:basis-auto lg:flex-nowrap lg:gap-1">
          <Link
            to="/"
            className="px-3 py-1 rounded-lg text-sm font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all [&.active]:text-amber-400 [&.active]:bg-amber-500/10"
          >
            Optimizer
          </Link>
          <Link
            to="/builder"
            className="px-3 py-1 rounded-lg text-sm font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all [&.active]:text-amber-400 [&.active]:bg-amber-500/10"
          >
            Builder
          </Link>
          <Link
            to="/items"
            className="px-3 py-1 rounded-lg text-sm font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all [&.active]:text-amber-400 [&.active]:bg-amber-500/10"
          >
            Items
          </Link>
          <Link
            to="/guides"
            className="px-3 py-1 rounded-lg text-sm font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all [&.active]:text-amber-400 [&.active]:bg-amber-500/10"
          >
            Guides
          </Link>
          <Link
            to="/roll"
            className="px-3 py-1 rounded-lg text-sm font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all [&.active]:text-amber-400 [&.active]:bg-amber-500/10"
          >
            Roll
          </Link>
          <Link
            to="/roll-odds"
            className="whitespace-nowrap px-3 py-1 rounded-lg text-sm font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all [&.active]:text-amber-400 [&.active]:bg-amber-500/10"
          >
            Roll Odds
          </Link>
          <Link
            to="/arcade"
            className="px-3 py-1 rounded-lg text-sm font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all [&.active]:text-amber-400 [&.active]:bg-amber-500/10"
          >
            Arcade 3D
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <HeaderHextechButton />
        </div>
      </div>
    </header>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html>
      <head>
        <HeadContent />
      </head>
      <body>
        <HextechOverlayProvider>
          <NavHeader />
          {children}
        </HextechOverlayProvider>
        <Scripts />
      </body>
      <SpeedInsights />
    </html>
  )
}
