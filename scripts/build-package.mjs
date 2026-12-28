/**
 * Builds the `lucevias` npm package: a React component per icon plus an index
 * with re-exports, and the same icons once more per weight (`lucevias/regular`).
 *
 * The source is `packages/core/svg` through the shared parsing in
 * `svg-source.mjs`: the package and the `@luceviasicons/core` metadata grow from the same files.
 *
 * Run: `npm run pkg:generate`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { collectIcons, componentName, ROOT, WEIGHTS } from './svg-source.mjs'

const SRC = join(ROOT, 'packages/icons/src')

/** kebab attributes → camelCase for JSX. */
const toJsxAttrs = (markup) =>
  markup
    .replace(/([a-z])-([a-z])/g, (m, a, b) =>
      /stroke|fill|clip|font|text|marker|stop|flood|paint/.test(m) ? a + b.toUpperCase() : m,
    )
    .replace(/stroke-width=/g, 'strokeWidth=')
    .replace(/stroke-linejoin=/g, 'strokeLinejoin=')
    .replace(/stroke-linecap=/g, 'strokeLinecap=')
    .replace(/stroke-dasharray=/g, 'strokeDasharray=')
    .replace(/fill-rule=/g, 'fillRule=')
    .replace(/clip-rule=/g, 'clipRule=')

const icons = collectIcons()

rmSync(SRC, { recursive: true, force: true })
mkdirSync(join(SRC, 'icons'), { recursive: true })

// --- base component -----------------------------------------------------

writeFileSync(
  join(SRC, 'Icon.tsx'),
  `import { forwardRef, type SVGProps } from 'react'

export type Weight = ${WEIGHTS.map((w) => `'${w}'`).join(' | ')}

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'color'> & {
  /** Side size in pixels. */
  size?: number | string
  /** Stroke/fill color. Inherited from the parent by default. */
  color?: string
  /**
   * Color of the muted layer in the duotone weight. Defaults to \`color\`, so
   * duotone renders in a single color until you ask for a second one. No effect
   * on the other weights, which are drawn in one color to begin with.
   */
  accentColor?: string
  /** Weight. A missing one falls back to regular. */
  weight?: Weight
}

type BaseProps = IconProps & {
  viewBox: string
  variants: Partial<Record<Weight, React.ReactNode>> & { regular: React.ReactNode }
}

/** Shared wrapper: every icon in the package renders through it. */
export const IconBase = /* #__PURE__ */ forwardRef<SVGSVGElement, BaseProps>(function IconBase(
  { size = 24, color = 'currentColor', accentColor, weight = 'regular', viewBox, variants, style, ...props },
  ref,
) {
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={viewBox}
      fill="none"
      color={color}
      // the duotone markup reads this variable; unset, it falls back to currentColor
      style={accentColor ? { ...style, ['--lucevias-accent' as string]: accentColor } : style}
      {...props}
    >
      {variants[weight] ?? variants.regular}
    </svg>
  )
})
`,
)

// --- drawings --------------------------------------------------------------

// The markup is apart from the components because two entries need it: the
// index with all weights and `lucevias/<weight>` with one. Shared, it is in the
// package once; a second copy would double 17 MB.
//
// One file sorted by icon, not a file per weight. The weights of an icon are
// nearly the same paths, and gzip finds the repeats only when they are close:
// split by weight, an app that imports from the index would get heavier.
const drawing = (name, weight) => `${componentName(name)}_${weight}`

writeFileSync(
  join(SRC, 'drawings.tsx'),
  icons
    .flatMap(({ name, variants }) =>
      Object.entries(variants).map(
        ([weight, markup]) => `export const ${drawing(name, weight)} = (
  <>
    ${toJsxAttrs(markup).replace(/></g, '>\n    <')}
  </>
)
`,
      ),
    )
    .join('\n'),
)

// --- one component per icon ---------------------------------------------

for (const { name, variants, viewBox } of icons) {
  const component = componentName(name)
  const weights = Object.keys(variants)

  writeFileSync(
    join(SRC, 'icons', `${component}.tsx`),
    `import { forwardRef } from 'react'
import { IconBase, type IconProps } from '../Icon'
import { ${weights.map((w) => `${drawing(name, w)} as ${w}`).join(', ')} } from '../drawings'

const variants = { ${weights.join(', ')} }

/**
 * ${name}
 *
 * \`#__PURE__\` is mandatory: without it the bundler treats the forwardRef call
 * as a side effect and pulls every icon into the build instead of the imported one.
 */
export const ${component} = /* #__PURE__ */ forwardRef<SVGSVGElement, IconProps>(
  function ${component}(props, ref) {
    return <IconBase ref={ref} viewBox="${viewBox}" variants={variants} {...props} />
  },
)
`,
  )
}

// --- one entry per weight -------------------------------------------------

// An app that draws one weight downloads the other five with every icon: the
// bundler can't know which `weight` a component gets. Here there is nothing to
// choose, so there is nothing extra to download.
for (const weight of WEIGHTS) {
  writeFileSync(
    join(SRC, `${weight}.tsx`),
    `import { forwardRef } from 'react'
import { IconBase, type IconProps as AllProps } from './Icon'
import * as drawings from './drawings'

/** Props of an icon in one weight: there is no \`weight\` to choose. */
export type IconProps = Omit<AllProps, ${weight === 'duotone' ? "'weight'" : "'weight' | 'accentColor'"}>

${icons
  .map(({ name, variants, viewBox }) => {
    const component = componentName(name)
    // a weight that is not drawn falls back to regular, as in the index
    const drawn = drawing(name, variants[weight] ? weight : 'regular')
    // the drawing goes in as `regular`, the one IconBase draws by default
    return `/** ${name} */
export const ${component} = /* #__PURE__ */ forwardRef<SVGSVGElement, IconProps>(function ${component}(props, ref) {
  return <IconBase ref={ref} viewBox="${viewBox}" variants={{ regular: drawings.${drawn} }} {...props} />
})`
  })
  .join('\n\n')}
`,
  )
}

// --- index --------------------------------------------------------------

const names = icons.map((i) => i.name)

writeFileSync(
  join(SRC, 'index.ts'),
  `export { IconBase } from './Icon'
export type { IconProps, Weight } from './Icon'

${names.map((n) => `export { ${componentName(n)} } from './icons/${componentName(n)}'`).join('\n')}
`,
)

console.log(`Generated ${names.length} components in packages/icons/src`)
