<script setup lang="ts">
defineProps<{ to: string; disabled?: boolean }>()
</script>

<template>
  <router-link v-slot="{ href, navigate, isExactActive }" :to="to" custom>
    <button v-if="disabled" type="button" class="aq-nav aq-nav-disabled" disabled>
      <slot />
    </button>
    <a v-else :href="href" class="aq-nav" :class="{ 'aq-nav-current': isExactActive }" :aria-current="isExactActive ? 'page' : undefined" @click="navigate">
      <slot />
    </a>
  </router-link>
</template>
