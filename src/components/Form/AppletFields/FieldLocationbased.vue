<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from 'vue';
import i18next from 'i18next';

import LocationSearch, {
  type LocationResult
} from '@/components/Form/SettingFields/LocationSearch.vue';
import { appletConfigContextKey } from '@/utils/applet-config-context.ts';
import { useClientApi } from '@/ws/index.ts';

import type { ITypeaheadOption } from '@/ws/api/applets.ts';

import { Select as DSelect, Toggle as DToggle } from '(vendor)/daisy-ui-kit/index.ts';

/**
 * Tidbyt "locationbased" schema field
 * (https://tidbyt.dev/docs/reference/schema#locationbased).
 *
 * The user picks a place. The applet's Starlark `handler` receives that place
 * as a JSON string and returns a list of options. The chosen option, stored as
 * the JSON string `{"display": ..., "value": ...}`, is the field value: applets
 * read it with `json.decode(config.get(id))["value"]`.
 */
interface Props {
  id: string;
  handler?: string;
  default?: string;
}

const { id, handler, default: defaultValue }: Props = defineProps<Props>();

// Older admin versions stored the raw place object here; it is replaced on the next pick.
const modelValue = defineModel<string | LocationResult>();

const ctx = inject(appletConfigContextKey, null);
const { applets, settings } = useClientApi();

const useDeviceLocation = ref(false);
const emptyPlace: LocationResult = { lat: '', lng: '' };
const place = ref<LocationResult>(isPlace(modelValue.value) ? modelValue.value : emptyPlace);
const options = ref<ITypeaheadOption[]>([]);
const isLoading = ref(false);
const hasError = ref(false);
const hasSearched = ref(false);
const isOptionChosen = ref(false);
const rootRef = ref<HTMLElement | null>(null);
// A place alone is not a value. Without this check, saving would silently drop it.
const isOptionMissing = computed(
  () => Boolean(place.value.lat && place.value.lng) && !isOptionChosen.value
);
let requestSeq = 0;

function isPlace(value: unknown): value is LocationResult {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    'lat' in (value as object) &&
    'lng' in (value as object)
  );
}

function parseOption(value: unknown): ITypeaheadOption | null {
  if (typeof value !== 'string' || !value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || !('value' in parsed)) return null;
    const option = parsed as { display?: unknown; value: ITypeaheadOption['value'] };
    return {
      display: typeof option.display === 'string' ? option.display : String(option.value),
      value: option.value
    };
  } catch {
    return null;
  }
}

const selected = computed(() => parseOption(modelValue.value) ?? parseOption(defaultValue));

const selectOptions = computed(() =>
  options.value.map((option, index) => ({ label: option.display, value: String(index) }))
);

const selectedIndex = computed({
  get: () => {
    const index = options.value.findIndex(
      (option) => JSON.stringify(option.value) === JSON.stringify(selected.value?.value)
    );
    return index === -1 ? '' : String(index);
  },
  set: (index: string) => {
    const option = index === '' ? undefined : options.value[Number(index)];
    if (option) selectOption(option);
  }
});

function selectOption(option: ITypeaheadOption) {
  modelValue.value = JSON.stringify({ display: option.display, value: option.value });
  isOptionChosen.value = true;
}

async function loadOptions(next: LocationResult) {
  const seq = ++requestSeq;
  options.value = [];
  isOptionChosen.value = false;
  hasError.value = false;
  hasSearched.value = false;
  isLoading.value = false;
  if (!next.lat || !next.lng || !handler || !ctx || !applets) return;

  isLoading.value = true;

  try {
    const result = await applets.callTypeaheadHandler(
      ctx.packageName,
      handler,
      JSON.stringify(next)
    );
    if (seq !== requestSeq) return;
    options.value = result;
    // The saved option can be among the results; then there is nothing left to choose.
    isOptionChosen.value = selectedIndex.value !== '';
  } catch {
    if (seq !== requestSeq) return;
    hasError.value = true;
  } finally {
    if (seq === requestSeq) {
      isLoading.value = false;
      hasSearched.value = true;
    }
  }
}

watch(place, (next) => void loadOptions(next), { immediate: true });

watch(useDeviceLocation, async (enabled) => {
  if (!enabled) {
    place.value = emptyPlace;
    return;
  }
  if (!settings) return;
  try {
    const allSettings = await settings.getAll();
    const locationSetting = allSettings.find((s) => s.key === 'location');
    if (useDeviceLocation.value && locationSetting?.value) {
      place.value = JSON.parse(locationSetting.value) as LocationResult;
    }
  } catch {
    // ignore parse/API errors — keep existing value
  }
});

// Uses the form's own validation. The toggle carries the message, because it is
// the only control that is always visible.
function updateValidity() {
  rootRef.value
    ?.querySelector<HTMLInputElement>('input[type="checkbox"]')
    ?.setCustomValidity(
      isOptionMissing.value ? i18next.t('fieldLocationbasedComponent.optionMissing') : ''
    );
}

onMounted(updateValidity);
watch(isOptionMissing, updateValidity);
</script>

<template>
  <div ref="rootRef" class="component--field-locationbased" :data-handler="handler">
    <label class="flex items-center gap-2 mb-2 text-sm cursor-pointer">
      <DToggle v-model="useDeviceLocation" :id="`${id}-use-device`" />
      <span data-testid="use-device-location-label">{{
        $t('fieldLocationbasedComponent.useDeviceLocation')
      }}</span>
    </label>
    <LocationSearch
      v-if="!useDeviceLocation"
      :id
      v-model="place"
      :required="false"
      @clear="place = emptyPlace"
    />

    <p v-if="isLoading" class="mt-2 text-sm" data-testid="locationbased-loading">
      {{ $t('fieldLocationbasedComponent.loading') }}
    </p>
    <p v-else-if="hasError" class="mt-2 text-sm text-error" data-testid="locationbased-error">
      {{ $t('fieldLocationbasedComponent.error') }}
    </p>
    <p
      v-else-if="hasSearched && !options.length"
      class="mt-2 text-sm text-warning"
      data-testid="locationbased-empty"
    >
      {{ $t('fieldLocationbasedComponent.noOptions') }}
    </p>
    <DSelect
      v-else-if="options.length"
      :id="`${id}-options`"
      v-model="selectedIndex"
      class="mt-2"
      :aria-label="$t('fieldLocationbasedComponent.chooseOption')"
      :options="[
        { label: $t('fieldLocationbasedComponent.chooseOption'), value: '', disabled: true },
        ...selectOptions
      ]"
      data-testid="locationbased-options"
    />

    <p v-if="selected" class="mt-2 text-sm" data-testid="locationbased-selected">
      {{ $t('fieldLocationbasedComponent.selected', { display: selected.display }) }}
    </p>
  </div>
</template>
