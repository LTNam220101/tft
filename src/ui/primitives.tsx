import type { ComponentPropsWithoutRef, ReactNode } from 'react'

function classes(base: string, extra?: string) {
  return extra ? `${base} ${extra}` : base
}

export function Page({ wide, className, ...props }: ComponentPropsWithoutRef<'main'> & { wide?: boolean }) {
  return <main {...props} className={classes(wide ? 'tf-page tf-page--wide' : 'tf-page', className)} />
}

export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow?: ReactNode
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return <header className="tf-page-header">
    <div className="min-w-0">
      {eyebrow && <p className="tf-eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {description && <p className="tf-page-description">{description}</p>}
    </div>
    {actions && <div className="tf-page-actions">{actions}</div>}
  </header>
}

export function Button({ variant = 'secondary', className, type = 'button', ...props }: ComponentPropsWithoutRef<'button'> & {
  variant?: 'primary' | 'secondary' | 'quiet'
}) {
  return <button {...props} type={type} className={classes(`tf-button tf-button--${variant}`, className)} />
}

export function Panel({ className, ...props }: ComponentPropsWithoutRef<'section'>) {
  return <section {...props} className={classes('tf-panel', className)} />
}

export function Notice({ title, children, tone = 'neutral' }: {
  title: string
  children: ReactNode
  tone?: 'neutral' | 'error'
}) {
  return <section className="tf-notice" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
    <h3>{title}</h3><p>{children}</p>
  </section>
}
