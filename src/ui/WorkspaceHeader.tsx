import { Link, useLocation } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { HeaderHextechButton } from '~/hextechOverlay/HextechOverlaySystem'

const workspaces = [
  { label: 'Plan', tools: [
    { to: '/', label: 'Optimizer' }, { to: '/trait-ladder', label: 'Trait Ladder' },
    { to: '/builder', label: 'Team Builder' }, { to: '/guides', label: 'Guides' }, { to: '/items', label: 'Items' },
  ] },
  { label: 'Calculate', tools: [
    { to: '/economy', label: 'Economy' }, { to: '/roll-odds', label: 'Roll Odds' },
  ] },
  { label: 'Analyze', tools: [
    { to: '/stats', label: 'Player Stats' }, { to: '/stats/rank-history', label: 'Rank & LP' },
    { to: '/meta/vn', label: 'VN Meta' }, { to: '/recap/2026', label: '2026 Recap' },
  ] },
  { label: 'Play', tools: [
    { to: '/roll', label: 'Roll Simulator' }, { to: '/arcade', label: 'Arcade 3D' },
  ] },
] as const

export function WorkspaceHeader() {
  const pathname = useLocation({ select: location => location.pathname.replace(/\/$/, '') || '/' })
  const toolPath = pathname.startsWith('/player/') ? '/stats' : pathname.startsWith('/recap/2026/') ? '/recap/2026' : pathname
  const current = workspaces.find(group => group.tools.some(tool => tool.to === toolPath))
  const header = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = header.current
    if (!element) return
    const update = () => document.documentElement.style.setProperty('--tf-shell-height', `${element.offsetHeight}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => {
      observer.disconnect()
      document.documentElement.style.removeProperty('--tf-shell-height')
    }
  }, [])

  return <header ref={header} className="tf-shell">
    <div className="tf-shell-row">
      <Link to="/" className="tf-brand" aria-label="T-Flex-T home">
        <span className="tf-brand-mark" aria-hidden="true">TF</span><span>T-Flex-T</span>
      </Link>
      <nav className="tf-workspaces" aria-label="Workspaces">
        {workspaces.map(group => <Link key={group.label} to={group.tools[0].to}
          className="tf-nav-link" data-selected={group === current} aria-current={group === current ? 'true' : undefined}>
          {group.label}
        </Link>)}
      </nav>
      <div className="tf-shell-actions"><HeaderHextechButton /></div>
    </div>
    {current && <nav className="tf-tools" aria-label={`${current.label} tools`}>
      {current.tools.map(tool => <Link key={tool.to} to={tool.to} className="tf-tool-link"
        data-selected={tool.to === toolPath} aria-current={tool.to === toolPath ? tool.to === pathname ? 'page' : 'location' : undefined}>
        {tool.label}
      </Link>)}
    </nav>}
  </header>
}
