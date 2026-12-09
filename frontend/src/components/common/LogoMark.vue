<script setup lang="ts">
withDefaults(defineProps<{ size?: number | string }>(), { size: 24 })
</script>

<template>
  <!--
    Brand mark — Culprit. One luminous orb — the culprit, the thing that
    needs a look — and one sweeping arc of light whose gap faces the orb, as
    if the light just found it. The arc runs the brand ramp (cool #8FB2FF → warm
    #FFC66D): light warms as it focuses.
    Same geometry as scripts/gen-brand-assets.py and /public/logo.svg (the
    favicon): plate rx=5, orb r=3.1 at (13.3, 13.3), arc r=6.5 centred on
    (11.4, 11.4), a 250° sweep with round caps.
  -->
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    aria-hidden="true"
    :width="size"
    :height="size"
  >
    <defs>
      <linearGradient id="spot-cw" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0%" stop-color="#8FB2FF" />
        <stop offset="52%" stop-color="#D9D2C2" />
        <stop offset="100%" stop-color="#FFC66D" />
      </linearGradient>
      <radialGradient id="spot-orb" cx="38%" cy="32%" r="75%">
        <stop offset="0%" stop-color="#FFF6E2" />
        <stop offset="55%" stop-color="#FFC66D" />
        <stop offset="100%" stop-color="#E89B2E" />
      </radialGradient>
      <radialGradient id="spot-halo" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#FFC66D" stop-opacity="0.5" />
        <stop offset="100%" stop-color="#FFC66D" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="24" height="24" rx="5" fill="#151A22" />
    <circle cx="13.3" cy="13.3" r="5.6" fill="url(#spot-halo)" opacity="0.38" />
    <path
      d="M10.27 17.80 A 6.5 6.5 0 1 0 17.80 10.27"
      fill="none"
      stroke="url(#spot-cw)"
      stroke-width="1.5"
      stroke-linecap="round"
    />
    <circle cx="13.3" cy="13.3" r="3.1" fill="url(#spot-orb)" />
  </svg>
</template>
