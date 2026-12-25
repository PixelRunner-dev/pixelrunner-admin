import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

import FieldLocationbased from '@/components/Form/AppletFields/FieldLocationbased.vue';
import { appletConfigContextKey } from '@/utils/applet-config-context.ts';

vi.mock('i18next', () => ({ default: { t: (key: string) => key } }));

const mocks = vi.hoisted(() => ({
  getAll: vi.fn(),
  callTypeaheadHandler: vi.fn()
}));

vi.mock('@/ws/index.ts', () => ({
  useClientApi: () => ({
    settings: { getAll: mocks.getAll },
    applets: { callTypeaheadHandler: mocks.callTypeaheadHandler },
    isConnected: { value: true },
    state: { value: 'connected' },
    lastError: { value: null }
  })
}));

const DEVICE_LOCATION = {
  lat: '52.3676',
  lng: '4.9041',
  locality: 'Amsterdam',
  desc: 'Amsterdam, NL'
};
const PICKED_PLACE = {
  lat: '51.9244',
  lng: '4.4777',
  locality: 'Rotterdam',
  desc: 'Rotterdam, NL'
};
const HANDLER = 'location$location_handler';

const stubs = {
  LocationSearch: {
    props: ['id', 'modelValue', 'required'],
    emits: ['update:modelValue', 'clear'],
    template: '<input :id="id" type="text" data-testid="location-search" />'
  },
  DToggle: {
    props: ['id', 'modelValue'],
    emits: ['update:modelValue'],
    template:
      '<input :id="id" type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />'
  },
  DSelect: {
    props: ['id', 'modelValue', 'options'],
    emits: ['update:modelValue'],
    template:
      '<select :id="id" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option></select>'
  }
};

function mountField(props: Record<string, unknown> = {}, withContext = true) {
  return mount(FieldLocationbased, {
    props: { id: 'loc-1', handler: HANDLER, ...props },
    global: {
      mocks: {
        $t: (key: string, params?: Record<string, string>) =>
          params?.display ? `${key}:${params.display}` : key
      },
      stubs,
      provide: withContext
        ? {
            [appletConfigContextKey as symbol]: {
              packageName: 'buienradar',
              values: ref({}),
              setValue: vi.fn(),
              ensureDefault: vi.fn()
            }
          }
        : {}
    }
  });
}

async function pickPlace(wrapper: ReturnType<typeof mountField>, place = PICKED_PLACE) {
  wrapper.findComponent(stubs.LocationSearch).vm.$emit('update:modelValue', place);
  await flushPromises();
}

async function chooseOption(wrapper: ReturnType<typeof mountField>, index: number) {
  await wrapper.find('[data-testid="locationbased-options"]').setValue(String(index));
}

/** Whether the browser lets the surrounding form be submitted. */
function canSave(wrapper: ReturnType<typeof mountField>) {
  return (wrapper.find('input[type="checkbox"]').element as HTMLInputElement).checkValidity();
}

function lastSavedValue(wrapper: ReturnType<typeof mountField>) {
  const emitted = wrapper.emitted('update:modelValue');
  return emitted?.at(-1)?.[0];
}

beforeEach(() => {
  mocks.getAll
    .mockReset()
    .mockResolvedValue([{ key: 'location', value: JSON.stringify(DEVICE_LOCATION) }]);
  mocks.callTypeaheadHandler.mockReset().mockResolvedValue([]);
});

describe('FieldLocationbased.vue', () => {
  it('renders the toggle and LocationSearch by default', () => {
    const wrapper = mountField();
    expect(wrapper.find('.component--field-locationbased').exists()).toBe(true);
    expect(wrapper.find('input[type="checkbox"]').attributes('id')).toBe('loc-1-use-device');
    expect(wrapper.text()).toContain('fieldLocationbasedComponent.useDeviceLocation');
    expect(wrapper.find('[data-testid="location-search"]').exists()).toBe(true);
  });

  it('hides LocationSearch while device location is used and restores it after', async () => {
    const wrapper = mountField();
    const toggle = wrapper.find('input[type="checkbox"]');
    await toggle.setValue(true);
    expect(wrapper.find('[data-testid="location-search"]').exists()).toBe(false);
    await toggle.setValue(false);
    expect(wrapper.find('[data-testid="location-search"]').exists()).toBe(true);
  });

  it('calls the applet handler with the picked place as a JSON string', async () => {
    const wrapper = mountField();
    await pickPlace(wrapper);

    expect(mocks.callTypeaheadHandler).toHaveBeenCalledWith(
      'buienradar',
      HANDLER,
      JSON.stringify(PICKED_PLACE)
    );
  });

  it('never stores the raw place as the field value', async () => {
    mocks.callTypeaheadHandler.mockResolvedValue([]);
    const wrapper = mountField();
    await pickPlace(wrapper);

    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });

  it('stores a picked option as {"display","value"} JSON, also when it is the only one', async () => {
    mocks.callTypeaheadHandler.mockResolvedValue([
      { display: 'Rotterdam, Nederland', value: '2747891' }
    ]);
    const wrapper = mountField();
    await pickPlace(wrapper);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();

    await chooseOption(wrapper, 0);

    expect(JSON.parse(lastSavedValue(wrapper) as string)).toEqual({
      display: 'Rotterdam, Nederland',
      value: '2747891'
    });
  });

  it('keeps a value that is itself JSON unchanged', async () => {
    const value = '{"station_id":"40000027","station_name":"Berlin, Memhardstr."}';
    mocks.callTypeaheadHandler.mockResolvedValue([{ display: 'Berlin, Memhardstr.', value }]);
    const wrapper = mountField();
    await pickPlace(wrapper);
    await chooseOption(wrapper, 0);

    expect(JSON.parse(lastSavedValue(wrapper) as string).value).toBe(value);
  });

  it('blocks saving from picking a place until an option is chosen', async () => {
    mocks.callTypeaheadHandler.mockResolvedValue([
      { display: 'Rotterdam, Nederland', value: '2747891' }
    ]);
    const wrapper = mountField();
    expect(canSave(wrapper)).toBe(true);

    await pickPlace(wrapper);
    expect(canSave(wrapper)).toBe(false);

    await chooseOption(wrapper, 0);
    expect(canSave(wrapper)).toBe(true);
  });

  it.each([
    ['no options', () => mocks.callTypeaheadHandler.mockResolvedValue([])],
    ['an error', () => mocks.callTypeaheadHandler.mockRejectedValue(new Error('rpc failed'))]
  ])('blocks saving after %s until the place is cleared', async (_case, respond) => {
    respond();
    const wrapper = mountField();
    await pickPlace(wrapper);
    expect(canSave(wrapper)).toBe(false);

    wrapper.findComponent(stubs.LocationSearch).vm.$emit('clear');
    await flushPromises();

    expect(canSave(wrapper)).toBe(true);
    expect(wrapper.find('[data-testid="locationbased-empty"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="locationbased-error"]').exists()).toBe(false);
  });

  it('can be saved again without searching when an option was saved before', async () => {
    const wrapper = mountField({
      modelValue: JSON.stringify({ display: 'De Bilt, Nederland', value: '2757783' })
    });
    await flushPromises();

    expect(wrapper.findComponent(stubs.LocationSearch).props('required')).toBe(false);
    expect(canSave(wrapper)).toBe(true);
  });

  it('accepts a saved option that is among the new results', async () => {
    const option = { display: 'Rotterdam, Nederland', value: '2747891' };
    mocks.callTypeaheadHandler.mockResolvedValue([option]);
    const wrapper = mountField({ modelValue: JSON.stringify(option) });
    await pickPlace(wrapper);

    expect(canSave(wrapper)).toBe(true);
  });

  it('forgets the device location when the toggle is turned off again', async () => {
    const wrapper = mountField();
    const toggle = wrapper.find('input[type="checkbox"]');
    await toggle.setValue(true);
    await flushPromises();
    expect(canSave(wrapper)).toBe(false);

    await toggle.setValue(false);
    await flushPromises();
    expect(canSave(wrapper)).toBe(true);
  });

  it('lets the user choose between several options', async () => {
    mocks.callTypeaheadHandler.mockResolvedValue([
      { display: 'Amsterdam, Nederland', value: '2759794' },
      { display: 'Amsterdam-Zuidoost, Nederland', value: '100000179' }
    ]);
    const wrapper = mountField();
    await pickPlace(wrapper);

    const select = wrapper.find('[data-testid="locationbased-options"]');
    expect(select.exists()).toBe(true);
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      'fieldLocationbasedComponent.chooseOption',
      'Amsterdam, Nederland',
      'Amsterdam-Zuidoost, Nederland'
    ]);

    await select.setValue('1');

    expect(JSON.parse(lastSavedValue(wrapper) as string)).toEqual({
      display: 'Amsterdam-Zuidoost, Nederland',
      value: '100000179'
    });
  });

  it('shows the current selection from a saved option value', async () => {
    const wrapper = mountField({
      modelValue: JSON.stringify({ display: 'De Bilt, Nederland', value: '2757783' })
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="locationbased-selected"]').text()).toBe(
      'fieldLocationbasedComponent.selected:De Bilt, Nederland'
    );
  });

  it('shows the applet default when nothing is saved', () => {
    const wrapper = mountField({ default: '{"value": "2757783"}' });

    expect(wrapper.find('[data-testid="locationbased-selected"]').text()).toBe(
      'fieldLocationbasedComponent.selected:2757783'
    );
  });

  it('resolves a legacy raw place value through the handler on mount', async () => {
    mocks.callTypeaheadHandler.mockResolvedValue([
      { display: 'Amsterdam, Nederland', value: '2759794' }
    ]);
    const wrapper = mountField({ modelValue: DEVICE_LOCATION });
    await flushPromises();

    expect(mocks.callTypeaheadHandler).toHaveBeenCalledWith(
      'buienradar',
      HANDLER,
      JSON.stringify(DEVICE_LOCATION)
    );
    expect(canSave(wrapper)).toBe(false);
    await chooseOption(wrapper, 0);
    expect(JSON.parse(lastSavedValue(wrapper) as string)).toEqual({
      display: 'Amsterdam, Nederland',
      value: '2759794'
    });
  });

  it('shows a message when the handler returns no options', async () => {
    const wrapper = mountField();
    await pickPlace(wrapper);

    expect(wrapper.find('[data-testid="locationbased-empty"]').exists()).toBe(true);
  });

  it('shows an error when the handler call fails', async () => {
    mocks.callTypeaheadHandler.mockRejectedValue(new Error('rpc failed'));
    const wrapper = mountField();
    await pickPlace(wrapper);

    expect(wrapper.find('[data-testid="locationbased-error"]').exists()).toBe(true);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });

  it('ignores a stale handler response when a newer place was picked', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    mocks.callTypeaheadHandler
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          })
      )
      .mockResolvedValueOnce([{ display: 'Rotterdam, Nederland', value: '2747891' }]);
    const wrapper = mountField();

    await pickPlace(wrapper, DEVICE_LOCATION);
    await pickPlace(wrapper, PICKED_PLACE);
    resolveFirst([{ display: 'Amsterdam, Nederland', value: '2759794' }]);
    await flushPromises();

    const options = wrapper.find('[data-testid="locationbased-options"]').findAll('option');
    expect(options.map((o) => o.text())).toEqual([
      'fieldLocationbasedComponent.chooseOption',
      'Rotterdam, Nederland'
    ]);
  });

  it('uses the device location as the place when the toggle is enabled', async () => {
    const wrapper = mountField();
    await wrapper.find('input[type="checkbox"]').setValue(true);
    await flushPromises();

    expect(mocks.getAll).toHaveBeenCalled();
    expect(mocks.callTypeaheadHandler).toHaveBeenCalledWith(
      'buienradar',
      HANDLER,
      JSON.stringify(DEVICE_LOCATION)
    );
  });

  it('does not call a handler without an applet config context', async () => {
    const wrapper = mountField({}, false);
    await pickPlace(wrapper);

    expect(mocks.callTypeaheadHandler).not.toHaveBeenCalled();
  });
});
