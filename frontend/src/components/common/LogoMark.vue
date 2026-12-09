<script setup lang="ts">
withDefaults(defineProps<{ size?: number | string }>(), { size: 24 })
</script>

<template>
  <!--
    Brand mark — Culprit. Three lines of a redacted case file: the noise is
    blacked out, one line is left standing in vermillion — the one that names
    the culprit, breaking out of the block on both sides.
    Printed matter, not screen light: flat fills, no gradients, no glow.
    The plate carries a hairline edge — without one it disappears into any
    dark surface (the app header taught us that).
    Same geometry as scripts/gen-brand-assets.py and /public/logo.svg (the
    favicon): plate rx=5, three bars h=2.7 rx=0.8 — dim (x=4.4, w=10.2),
    vermillion (x=3, w=18), dim (x=4.4, w=7.6).
  -->
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    aria-hidden="true"
    :width="size"
    :height="size"
  >
    <rect
      width="24"
      height="24"
      rx="5"
      fill="#222831"
      stroke="#F4F1EA"
      stroke-opacity="0.22"
      stroke-width="0.8"
    />
    <rect x="4.4" y="6.4" width="10.2" height="2.7" rx="0.8" fill="#F4F1EA" opacity="0.55" />
    <rect x="3" y="10.65" width="18" height="2.7" rx="0.8" fill="#E5482C" />
    <rect x="4.4" y="14.9" width="7.6" height="2.7" rx="0.8" fill="#F4F1EA" opacity="0.55" />
  </svg>
</template>
