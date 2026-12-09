<script setup lang="ts">
withDefaults(defineProps<{ size?: number | string }>(), { size: 24 })
</script>

<template>
  <!--
    Brand mark — Spotlight.
    A seven-blade aperture mid-swirl, focused on one amber point — the thing
    that needs a look. Seven blades keep the K8s wheel's count; the seams are
    the camera iris that focuses light onto a single subject.
    Same geometry as scripts/gen-brand-assets.py and /public/logo.svg (the
    favicon), so the logo reads the same everywhere: dark rounded plate,
    white heptagon r=7.3, blade seams to r=5.1 rotated half a step,
    amber focal point r=1.8 in signal-watch.
  -->
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    aria-hidden="true"
    :width="size"
    :height="size"
  >
    <rect width="24" height="24" rx="5" fill="#151A22" />
    <polygon
      points="12.00,4.70 17.71,7.45 19.12,13.62 15.17,18.58 8.83,18.58 4.88,13.62 6.29,7.45"
      fill="none"
      stroke="#EEF1F5"
      stroke-width="1.4"
      stroke-linejoin="round"
    />
    <g
      fill="none"
      stroke="#EEF1F5"
      stroke-width="1.1"
      stroke-linecap="round"
      opacity="0.8"
    >
      <line x1="12.00" y1="4.70" x2="16.97" y2="10.87" />
      <line x1="17.71" y1="7.45" x2="15.99" y2="15.18" />
      <line x1="19.12" y1="13.62" x2="12.00" y2="17.10" />
      <line x1="15.17" y1="18.58" x2="8.01" y2="15.18" />
      <line x1="8.83" y1="18.58" x2="7.03" y2="10.87" />
      <line x1="4.88" y1="13.62" x2="9.79" y2="7.41" />
      <line x1="6.29" y1="7.45" x2="14.21" y2="7.41" />
    </g>
    <circle cx="12" cy="12" r="1.8" fill="#F5B13D" />
  </svg>
</template>
