<template>
  <div class="paper-ground" aria-hidden="true">
    <svg class="paper-noise" xmlns="http://www.w3.org/2000/svg">
      <filter id="landing-paper-noise" x="0" y="0" width="100%" height="100%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.85"
          numOctaves="4"
          stitchTiles="stitch"
        />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="100%" height="100%" filter="url(#landing-paper-noise)" />
    </svg>
  </div>
</template>

<style scoped>
.paper-ground {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background:
    radial-gradient(circle at 50% 46%, #faf8f3 0%, #f3eee4 46%, #eae4d7 100%);
}

.paper-noise {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0.045;
  mix-blend-mode: multiply;
}
</style>
