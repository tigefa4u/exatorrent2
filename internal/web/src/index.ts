import './index.css';
import Index from './Index.svelte';
import { mount } from 'svelte';

mount(Index, {
  target: document.getElementById('app')!
});
