---
name: Obsidian Gold
colors:
  surface: '#13131b'
  surface-dim: '#13131b'
  surface-bright: '#393841'
  surface-container-lowest: '#0d0d15'
  surface-container-low: '#1b1b23'
  surface-container: '#1f1f27'
  surface-container-high: '#292932'
  surface-container-highest: '#34343d'
  on-surface: '#e4e1ed'
  on-surface-variant: '#d4c4b0'
  inverse-surface: '#e4e1ed'
  inverse-on-surface: '#303038'
  outline: '#9d8f7c'
  outline-variant: '#504535'
  surface-tint: '#fabc4d'
  primary: '#ffc665'
  on-primary: '#432c00'
  primary-container: '#e5a93c'
  on-primary-container: '#5e4000'
  inverse-primary: '#7e5700'
  secondary: '#ffba4d'
  on-secondary: '#442b00'
  secondary-container: '#c18519'
  on-secondary-container: '#3c2500'
  tertiary: '#e5cd94'
  on-tertiary: '#3d2f04'
  tertiary-container: '#c8b27b'
  on-tertiary-container: '#544417'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#ffdead'
  primary-fixed-dim: '#fabc4d'
  on-primary-fixed: '#281900'
  on-primary-fixed-variant: '#604100'
  secondary-fixed: '#ffddb2'
  secondary-fixed-dim: '#ffba4d'
  on-secondary-fixed: '#291800'
  on-secondary-fixed-variant: '#624000'
  tertiary-fixed: '#f9e0a5'
  tertiary-fixed-dim: '#dcc48c'
  on-tertiary-fixed: '#241a00'
  on-tertiary-fixed-variant: '#554518'
  background: '#13131b'
  on-background: '#e4e1ed'
  surface-variant: '#34343d'
typography:
  display-lg:
    fontFamily: Outfit
    fontSize: 40px
    fontWeight: '700'
    lineHeight: 48px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Outfit
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 40px
    letterSpacing: -0.015em
  headline-lg-mobile:
    fontFamily: Outfit
    fontSize: 26px
    fontWeight: '600'
    lineHeight: 34px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Outfit
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
  headline-sm:
    fontFamily: Outfit
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
  body-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 18px
    letterSpacing: 0.02em
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.04em
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 10px
    fontWeight: '700'
    lineHeight: 14px
    letterSpacing: 0.06em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-sm: 0.75rem
  margin: 1.25rem
  margin-lg: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2.5rem
---

## Brand & Style

This design system delivers an ultra-premium, cinematic experience centered around the aura of private VIP screening rooms, premiere galas, and bespoke event access. The visual language bridges modern architectural minimalism with tactile luxury. 

- **Audience:** Discerning cinephiles, patrons of VIP theatre suites, and cultural attendees seeking seamless, white-glove event booking.
- **Aesthetic Movement:** Neo-Cinematic Luxury. Deep, light-absorbing obsidian foundations meet refined, luminous gold leaf accents, precise geometric structuring, and subtle atmospheric glows reminiscent of high-end projection rooms and physical gold-embossed ticket stubs.
- **Emotional Response:** Exclusivity, quiet prestige, anticipation, and effortless precision.

## Colors

The palette is engineered specifically for deep dark mode, ensuring immersive visual comfort under low-light ambient viewing conditions while accentuating key interaction points with radiant gold luminescence.

- **Base Canvas (`#0B0B0F`):** Obsidian black background absorbing ambient light, providing maximum contrast for typography and imagery.
- **Surface & Cards (`#16161E`):** Charcoal slate container tier serving as the structural baseline for elevated surfaces, bottom sheets, and interactive cards.
- **Primary Accent (`#E5A93C`):** Cinematic Gold. Reserved for primary calls-to-action, active indicators, and high-tier VIP confirmations.
- **Secondary Accent (`#D19228`):** Deep burnished gold for borders, pressed states, and secondary emphasis.
- **Tertiary Accent (`#FBE2A7`):** Radiant champagne highlight used selectively for glowing badges, active seat highlights, and CineCoins accents.
- **Primary Text (`#FFFFFF`):** Pure white for titles, screen tags, and vital seat selection metrics.
- **Secondary Text (`#9CA3AF`):** Muted silver for metadata, theatre sound specs, runtimes, and secondary timestamps.

## Typography

Typography establishes an editorial balance: bold, architectural display headings rendered in Outfit provide a modern, screen-ready presence, paired with the warmth and legibility of Plus Jakarta Sans for body content, ticket parameters, and metadata.

- Scale down major section titles (`display-lg` and `headline-lg`) on mobile viewports using `headline-lg-mobile` to maintain visual balance on compact screens.
- Use uppercase styling exclusively for `label-sm` (e.g., audio tags like "DOLBY ATMOS", seat sectors like "VIP BOX", and status chips).
- Maintain tight negative tracking on Outfit headers to amplify the sharp, luxurious editorial tone.

## Layout & Spacing

The layout is built around a mobile-first fluid grid optimized for thumb-driven interactions, horizontal poster rails, and interactive seat maps.

- **Canvas & Margins:** Default outer mobile margin is set to `1.25rem` (`margin`), scaling to `2rem` (`margin-lg`) on tablets or extended widths. Horizontal carousels bleed to the screen edge with a `1.25rem` inline offset padding.
- **Seat Mapping & Grids:** Seat clusters and theater rows use `space-xs` and `space-sm` increments to balance density and tap target accuracy.
- **Vertical Hierarchy:** Use `space-lg` between distinct module blocks (e.g., Cast & Crew, Showtime Selectors, Hall Attributes) and `space-xl` prior to sticky booking footers.

## Elevation & Depth

Visual hierarchy does not rely on harsh drop shadows; instead, it uses luminous atmospheric backdrops, tinted boundary glows, and layered dark surfaces.

- **Base Tier (`#0B0B0F`):** Canvas backdrop.
- **Card Tier (`#16161E`):** Distinct from the canvas via a hairline border (`1px solid rgba(229, 169, 60, 0.12)`) rather than an opaque shadow.
- **Floating Modals & Sheets:** Surface `#1C1C26` layered with a low-opacity golden ambient drop: `0px 16px 36px -4px rgba(0, 0, 0, 0.75)`.
- **Golden Luminescence:** Key focal components—such as selected seats, CineCoins balances, and primary CTA triggers—feature an ambient radial bloom: `0px 4px 20px 0px rgba(229, 169, 60, 0.35)`.
- **Glass Overlays:** Bottom navigation bars and floating navigation headers use translucent `#0B0B0F` at 85% opacity with an 18px backdrop blur and top border in `rgba(229, 169, 60, 0.15)`.

## Shapes

The geometric framework balances sleek, soft curves with structural modernism (`roundedness: 2`).

- **Cards & Modals:** Standard curvature of `0.5rem` (`rounded`), scaling to `1rem` (`rounded-lg`) for major event showcase panels and checkout bottom sheets.
- **Interactive Badges & Buttons:** Fully curved pill geometries (`9999px`) are applied strictly to CineCoins badges, status indicators, and booking chips to contrast with structured card containers.
- **Seat Nodes:** Micro-rounded corners (`0.25rem`) representing theater lounge seats and private recliners.

## Components

### Buttons
- **Primary ("Reserve Experience"):** Solid Cinematic Gold (`#E5A93C`) background, charcoal black text (`#0B0B0F`), semibold tracking. Elevated with a soft gold glow (`0px 4px 16px rgba(229, 169, 60, 0.3)`).
- **Secondary / Ghost:** Transparent background enclosed in a 1px border of `rgba(229, 169, 60, 0.4)` with `#FFFFFF` text. Transitions to subtle gold fill on press.

### Chips & Showtime Selectors
- **Default State:** Charcoal Slate surface (`#16161E`), muted silver text (`#9CA3AF`), hairline border (`rgba(255, 255, 255, 0.06)`).
- **Active / Selected State:** Rich obsidian base surrounded by a radiant gold boundary (`#E5A93C`) with pure white text and an upper tertiary gold accent pip.

### CineCoins Badges
- Pill-shaped container utilizing a dark gold-tinted fill (`rgba(229, 169, 60, 0.15)`) bounded by a subtle gradient gold stroke (`#E5A93C` to `#D19228`).
- Displays a glowing metallic coin icon alongside a champagne-toned (`#FBE2A7`) numerical balance.

### Cards (Movies & Premieres)
- Vertical movie poster cards feature a smooth gradient fade from transparent to `#16161E` at the bottom third, housing title typography, format tags (e.g., IMAX, 70MM), and runtimes.
- Luxury Suite / Event Cards feature full `#16161E` backing, gold corner accents, and a subtle divider line separating timing from venue info.

### Input Fields
- Understated input zones using surface `#16161E` with inset 12px padding, placeholder text in `#9CA3AF`, and a focused state demarcated by an illuminated golden border and soft gold halo.

### Checkboxes & Seat Pickers
- **Available Seat:** Charcoal Slate outline with muted slate interior.
- **Reserved Seat:** Dim `#2A2A38` fill, crossed/inactive state.
- **Selected VIP Seat:** Vibrant `#E5A93C` fill, white beacon dot, and golden exterior halo.