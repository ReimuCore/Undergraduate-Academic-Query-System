import { onMounted, onUnmounted, ref } from 'vue'

export function useIsNarrow(maxWidth = 960) {
  const isNarrow = ref(window.innerWidth <= maxWidth)

  function update() {
    isNarrow.value = window.innerWidth <= maxWidth
  }

  onMounted(() => {
    update()
    window.addEventListener('resize', update)
  })

  onUnmounted(() => {
    window.removeEventListener('resize', update)
  })

  return isNarrow
}
