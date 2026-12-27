<script lang="ts">
  import { fileSize, progressPercent, safeNumber } from './core';

  export let bytescompleted: number | undefined;
  export let length: number | undefined;
  export let offset: number | undefined;

  let progress: number;

  $: progress = progressPercent(bytescompleted, length);
</script>

<div class="space-y-2 mt-1">
  <div class="bg-black rounded-full overflow-hidden">
    <div class="bg-blue-700  h-1.5" style="width:{progress}%" />
  </div>
  <div class="text-neutral-400 flex justify-between text-sm font-medium">
    <div class="break-all">
      {fileSize(bytescompleted)} / {fileSize(length)} (Off. {safeNumber(offset)})
    </div>
    <div>
      {progress?.toLocaleString('en-US', {
        maximumFractionDigits: 2,
        minimumFractionDigits: 2
      })} %
    </div>
  </div>
</div>
