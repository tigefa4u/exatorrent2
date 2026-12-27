<script lang="ts">
  import { toasts, dismissToast } from './core';
</script>

<div class="fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 px-4 py-4 pointer-events-none" aria-live="polite">
  {#each $toasts as toast (toast.id)}
    <button
      type="button"
      class="pointer-events-auto w-full max-w-xl rounded-md px-4 py-3 text-left text-sm font-medium shadow-lg focus:outline-none {toast.state === 'error' ? 'bg-red-900 text-red-100' : 'bg-emerald-900 text-emerald-100'}"
      title="Dismiss notification"
      on:click={() => dismissToast(toast.id)}>
      <span class="mr-2 uppercase opacity-75">{toast.state}</span>
      <span class="break-all">{toast.message}</span>
    </button>
  {/each}
</div>
