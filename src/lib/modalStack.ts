import { ref } from "vue";

/**
 * Every open BaseModal, oldest first. This lives outside the component because
 * `<script setup>` runs once per instance: a dialog opened on top of another
 * must see the same stack to sit above it and make the one beneath it recede.
 */
export const openModals = ref<string[]>([]);

let sequence = 0;

/** A process-unique id per modal instance, so the stack can tell them apart. */
export function nextModalId(): string {
  return `base-modal-${++sequence}`;
}
