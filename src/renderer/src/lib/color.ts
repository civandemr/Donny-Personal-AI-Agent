export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '')
  const value = parseInt(
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean,
    16
  )
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 }
}

export function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function lighten(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex)
  const mix = (c: number): number => Math.round(c + (255 - c) * amount)
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
}

/** Pick a foreground maximizing the minimum contrast across accent and hover tint. */
export function accentForeground(hex: string): '#000000' | '#ffffff' {
  const { r, g, b } = hexToRgb(hex)
  const linear = (channel: number): number => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = (channels: number[]): number =>
    channels.reduce((sum, c, i) => sum + linear(c) * [0.2126, 0.7152, 0.0722][i], 0)
  const normal = luminance([r, g, b])
  const hover = luminance([r, g, b].map((c) => Math.round(c + (255 - c) * 0.12)))
  // Black's worst state is the base; white's worst state is the lighter hover.
  return (normal + 0.05) / 0.05 >= 1.05 / (hover + 0.05) ? '#000000' : '#ffffff'
}
