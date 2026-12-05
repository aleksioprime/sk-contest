<script setup>
/** Администрирование людей: персоны, пользователи и синхронизация с SkolStream. */
import { computed, onMounted, ref, watch } from 'vue'
import { errorMessage, SkeletonTable, SyncStatusBadge, UiBadge, UiButton, UiCard, UiDialog, UiIcon, UiInput, UiSelect, UiSwitch, UiTable, useUrlQuery } from 'sk-ui'
import { createUser, fetchPersons, fetchSyncRuns, fetchUsers, setPersonAdmin, startSync, updateUser } from '@/api/people'
import { useAuthStore } from '@/stores/auth'
import { useListPage } from '@/utils/useListPage'
import { formatDateTime } from '@/utils/dates'

const auth = useAuthStore()
const PAGE = 50

const page = ref({ items: [], total: 0 })
const loading = ref(false)
const error = ref('')

const syncRuns = ref([])
const syncError = ref('')
const syncing = ref(false)

const kinds = [
  { value: '', label: 'Все' },
  { value: 'student', label: 'Ученики' },
  { value: 'employee', label: 'Сотрудники' },
  { value: 'external', label: 'Внешние' },
]
const personColumns = [
  { key: 'name', label: 'ФИО', primary: true },
  { key: 'kind', label: 'Тип' },
  { key: 'group', label: 'Класс или подразделение' },
  { key: 'email', label: 'Email' },
  { key: 'admin', label: 'Администратор' },
]
const userColumns = [
  { key: 'email', label: 'Email', primary: true },
  { key: 'person', label: 'Персона' },
  { key: 'group', label: 'Класс или подразделение' },
  { key: 'last_login', label: 'Последний вход' },
  { key: 'admin', label: 'Администратор' },
  { key: 'access', label: 'Доступ' },
]
const { route, setQuery } = useUrlQuery()
const tab = computed({
  get: () => route.query.tab === 'users' ? 'users' : 'persons',
  set: (value) => {
    if (value !== tab.value) setQuery({ tab: value === 'users' ? value : undefined, kind: undefined, page: undefined })
  },
})
const kind = computed({
  get: () => tab.value === 'persons' ? (kinds.find(({ value }) => value === route.query.kind)?.value ?? '') : '',
  set: (value) => {
    if (value !== kind.value) setQuery({ kind: value || undefined, page: undefined })
  },
})
const { search, searchTerm, offset, fitTotal } = useListPage(route, setQuery, PAGE, { filters: [tab, kind] })

let lastLoad = 0
async function load() {
  const request = ++lastLoad
  loading.value = true
  error.value = ''
  try {
    const params = { search: searchTerm.value, offset: offset.value, limit: PAGE }
    const result = tab.value === 'persons' ? await fetchPersons({ ...params, kind: kind.value }) : await fetchUsers(params)
    if (request !== lastLoad) return
    page.value = result
    fitTotal(result.total)
  } catch (e) {
    if (request === lastLoad) error.value = errorMessage(e)
  } finally {
    if (request === lastLoad) loading.value = false
  }
}

async function loadSync() {
  try {
    syncRuns.value = await fetchSyncRuns()
  } catch {
    syncRuns.value = []
  }
}

watch([tab, kind, offset, searchTerm], ([activeTab], [previousTab]) => {
  if (activeTab !== previousTab) page.value = { items: [], total: 0 }
  load()
}, { immediate: true })

async function runSync(mode) {
  syncing.value = true
  syncError.value = ''
  try {
    await startSync(mode)
    await loadSync()
  } catch (e) {
    syncError.value = errorMessage(e)
  } finally {
    syncing.value = false
  }
}

const updatingUsers = ref(new Set())
const updatingPersons = ref(new Set())

async function changeUserAdmin(user, isSuperuser) {
  updatingUsers.value.add(user.id)
  error.value = ''
  try {
    Object.assign(user, await updateUser(user.id, { is_superuser: isSuperuser }))
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    updatingUsers.value.delete(user.id)
  }
}

async function togglePersonAdmin(person, value) {
  updatingPersons.value.add(person.id)
  error.value = ''
  try {
    Object.assign(person, await setPersonAdmin(person.id, value))
  } catch (e) {
    error.value = errorMessage(e)
    await load()
  } finally {
    updatingPersons.value.delete(person.id)
  }
}

function personAdminLocked(person) {
  if (person.user_id && person.user_id === auth.user?.id) return 'Свои права снять нельзя'
  if (!person.email) return 'Нет email'
  if (!person.is_active && !person.is_superuser) return 'Отключён в SkolStream'
  return ''
}

const userOpen = ref(false)
const editingUser = ref(null)
const userForm = ref({})
const savingUser = ref(false)
const userError = ref('')
const notice = ref('')
const canEditName = computed(() => !editingUser.value?.person || editingUser.value.person.is_external)

function openUser(user = null) {
  editingUser.value = user
  userForm.value = {
    email: user?.email ?? '',
    full_name: user?.person?.full_name ?? '',
    password: '',
    is_employee: user ? !!user.person?.is_employee : true,
    is_superuser: false,
    is_active: user?.is_active ?? true,
  }
  userError.value = ''
  notice.value = ''
  userOpen.value = true
}

async function saveUser() {
  if (savingUser.value) return
  userError.value = ''
  savingUser.value = true
  const { email, full_name, password, is_employee, is_superuser, is_active } = userForm.value
  const user = editingUser.value
  try {
    if (user) {
      const changes = {}
      if (canEditName.value && full_name.trim() !== (user.person?.full_name ?? '')) changes.full_name = full_name.trim()
      if (is_employee !== !!user.person?.is_employee) changes.is_employee = is_employee
      if (is_active !== user.is_active && user.id !== auth.user?.id) changes.is_active = is_active
      if (password) changes.password = password
      if (Object.keys(changes).length) Object.assign(user, await updateUser(user.id, changes))
      notice.value = `Сохранено: ${user.email}`
      userOpen.value = false
      return
    }

    const created = await createUser({ email, full_name, password: password || null, is_employee, is_superuser })
    notice.value = `Создан ${created.email}${created.has_password ? ': можно входить по паролю' : ''}`
    userOpen.value = false
    if (tab.value === 'users') await load()
    else await setQuery({ tab: 'users', kind: undefined, page: undefined })
  } catch (e) {
    userError.value = errorMessage(e)
  } finally {
    savingUser.value = false
  }
}

function groupName(person) {
  return person?.study_class?.name || person?.departments?.map((item) => item.name).join(', ') || person?.organization || '-'
}

onMounted(loadSync)
</script>

<template>
  <div class="grid min-w-0 gap-5">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">Пользователи</h1>
        <p class="mt-1 text-ink-muted">Ученики и сотрудники приходят из SkolStream, внешние участники регистрируются сами.</p>
      </div>
      <UiButton variant="primary" icon="plus" @click="openUser()">Создать пользователя</UiButton>
    </div>

    <UiCard>
      <template #title>Синхронизация со SkolStream</template>
      <div class="flex flex-wrap items-center gap-3">
        <UiButton icon="refresh" :loading="syncing" @click="runSync('incremental')">Обновить изменения</UiButton>
        <UiButton variant="ghost" icon="refresh" :disabled="syncing" @click="runSync('full')">Полная выгрузка</UiButton>
        <span class="inline-flex items-center gap-1.5 text-sm text-ink-muted"><UiIcon name="clock" />Автоматически каждую ночь в 3:00</span>
      </div>
      <p v-if="syncError" role="alert" class="mt-3 text-sm text-red-700">{{ syncError }}</p>
      <ul v-if="syncRuns.length" class="mt-4 grid gap-2 text-sm">
        <li v-for="run in syncRuns.slice(0, 3)" :key="run.id" class="flex flex-wrap items-center gap-2">
          <SyncStatusBadge :status="run.status" />
          <span class="inline-flex items-center gap-1.5"><UiIcon name="history" />{{ formatDateTime(run.started_at) }}</span>
          <span class="text-ink-muted">{{ run.mode === 'full' ? 'полная' : 'изменения' }}</span>
          <span v-if="run.status === 'success'" class="text-ink-muted">
            · людей {{ run.stats.persons ?? 0 }}, классов {{ run.stats.classes ?? 0 }}, отключено {{ run.stats.deactivated ?? 0 }}
          </span>
          <span v-if="run.error" class="text-red-700">· {{ run.error }}</span>
        </li>
      </ul>
    </UiCard>

    <UiDialog v-model:open="userOpen" :title="editingUser ? 'Редактировать пользователя' : 'Новый пользователь'" :busy="savingUser">
      <form data-people-dialog class="grid gap-4" @submit.prevent="saveUser">
        <fieldset :disabled="savingUser" class="grid min-w-0 items-start gap-3 sm:grid-cols-2">
          <UiInput v-model="userForm.email" label="Email" type="email" required :readonly="!!editingUser" />
          <UiInput v-model="userForm.full_name" label="ФИО" maxlength="300" :readonly="!canEditName" :required="canEditName && !!editingUser?.person?.full_name" />
          <UiInput
            v-model="userForm.password"
            :label="editingUser ? 'Новый пароль' : 'Пароль'"
            type="text"
            minlength="8"
            maxlength="200"
            autocomplete="off"
            :hint="editingUser ? 'Оставьте пустым, чтобы сохранить текущий пароль.' : 'Необязательное поле.'"
          />
          <div class="grid gap-1">
            <UiSwitch v-model="userForm.is_employee" label="Сотрудник" />
            <UiSwitch v-if="!editingUser" v-model="userForm.is_superuser" label="Администратор" />
            <UiSwitch v-else v-model="userForm.is_active" label="Доступ к сервису" :disabled="editingUser.id === auth.user?.id" />
          </div>
        </fieldset>
        <p v-if="userError" role="alert" class="text-sm text-red-700">{{ userError }}</p>
        <div class="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
          <UiButton variant="ghost" :disabled="savingUser" @click="userOpen = false">Отмена</UiButton>
          <UiButton type="submit" variant="primary" :loading="savingUser">{{ editingUser ? 'Сохранить' : 'Создать' }}</UiButton>
        </div>
      </form>
    </UiDialog>

    <p v-if="notice" role="status" class="rounded-control bg-green-100 px-4 py-3 text-green-800">{{ notice }}</p>

    <div class="flex flex-wrap items-center gap-3">
      <div class="flex rounded-control border border-line bg-surface p-1 text-sm" role="tablist">
        <button
          v-for="item in [{ id: 'persons', label: 'Персоны' }, { id: 'users', label: 'Учётные записи' }]"
          :key="item.id"
          role="tab"
          type="button"
          :aria-selected="tab === item.id"
          class="rounded-[8px] px-3 py-1.5"
          :class="tab === item.id ? 'bg-brand-100 text-brand-700' : 'text-ink-muted hover:text-ink'"
          @click="tab = item.id"
        >
          {{ item.label }}
        </button>
      </div>
      <UiInput v-model="search" type="search" icon="search" placeholder="Фамилия или email" aria-label="Поиск" class="min-w-0 basis-full sm:flex-1 sm:max-w-xs" />
      <UiSelect v-if="tab === 'persons'" v-model="kind" aria-label="Тип">
        <option v-for="item in kinds" :key="item.value" :value="item.value">{{ item.label }}</option>
      </UiSelect>
      <span class="text-sm text-ink-muted">Найдено: {{ page.total }}</span>
    </div>

    <p v-if="error" role="alert" class="rounded-control bg-red-100 px-4 py-3 text-red-800">{{ error }}</p>

    <div class="people-tables min-w-0" :aria-busy="loading">
      <SkeletonTable v-if="loading && !page.items.length" :rows="6" :columns="5" />
      <p v-else-if="!page.items.length" class="rounded-card border border-line bg-surface px-4 py-8 text-center text-ink-muted">
        {{ search || kind ? 'Никого не нашли. Измените фильтры.' : 'Пока пусто. Запустите синхронизацию со SkolStream.' }}
      </p>
      <UiTable v-else-if="tab === 'persons'" label="Персоны" :columns="personColumns" :rows="page.items">
        <template #cell-name="{ row: person }">
          <span class="font-medium md:line-clamp-2" :title="person.full_name">{{ person.full_name || '-' }}</span>
        </template>
        <template #cell-kind="{ row: person }">
          <div class="flex flex-wrap gap-1">
            <UiBadge v-if="person.is_student" tone="brand">ученик</UiBadge>
            <UiBadge v-if="person.is_employee" tone="success">сотрудник</UiBadge>
            <UiBadge v-if="person.is_external" icon="user-plus">внешний</UiBadge>
            <UiBadge v-if="!person.is_active" tone="danger" icon="user-minus">неактивен</UiBadge>
          </div>
        </template>
        <template #cell-group="{ row: person }">
          <span class="md:line-clamp-2" :title="groupName(person)">{{ groupName(person) }}</span>
        </template>
        <template #cell-email="{ row: person }">{{ person.email || '-' }}</template>
        <template #cell-admin="{ row: person }">
          <UiSwitch
            :model-value="person.is_superuser"
            active-icon="shield"
            :label="`Администратор: ${person.full_name || person.email || 'пользователь'}`"
            :disabled="!!personAdminLocked(person)"
            :loading="updatingPersons.has(person.id)"
            :title="personAdminLocked(person) || 'Права администратора сервиса'"
            class="people-role"
            @update:model-value="togglePersonAdmin(person, $event)"
          />
        </template>
      </UiTable>
      <UiTable v-else label="Учётные записи" :columns="userColumns" :rows="page.items">
        <template #cell-email="{ row: user }">
          <button type="button" class="inline-flex max-w-full items-center gap-1.5 rounded-control text-start font-medium text-brand-700 hover:underline" :aria-label="`Редактировать пользователя: ${user.email}`" @click="openUser(user)">
            <UiIcon name="pencil" class="size-3.5" />
            <span class="min-w-0 wrap-anywhere">{{ user.email }}</span>
          </button>
        </template>
        <template #cell-person="{ row: user }">
          <span class="md:line-clamp-2" :title="user.person?.full_name">{{ user.person?.full_name || '-' }}</span>
        </template>
        <template #cell-group="{ row: user }">
          <span class="md:line-clamp-2" :title="groupName(user.person)">{{ groupName(user.person) }}</span>
        </template>
        <template #cell-last_login="{ row: user }">{{ formatDateTime(user.last_login_at) }}</template>
        <template #cell-admin="{ row: user }">
          <UiSwitch
            :model-value="user.is_superuser"
            active-icon="shield"
            :label="`Администратор: ${user.email}`"
            :disabled="user.id === auth.user?.id"
            :loading="updatingUsers.has(user.id)"
            class="people-role"
            @update:model-value="changeUserAdmin(user, $event)"
          />
        </template>
        <template #cell-access="{ row: user }">
          <UiBadge :tone="user.is_active ? 'success' : 'neutral'" :icon="user.is_active ? 'circle-check' : 'user-minus'">{{ user.is_active ? 'Включён' : 'Отключён' }}</UiBadge>
        </template>
      </UiTable>
    </div>

    <div v-if="page.total > PAGE" class="flex items-center gap-3 text-sm">
      <UiButton size="sm" :disabled="offset === 0" @click="offset = Math.max(0, offset - PAGE)">Назад</UiButton>
      <span>{{ offset + 1 }}–{{ Math.min(offset + PAGE, page.total) }} из {{ page.total }}</span>
      <UiButton size="sm" :disabled="offset + PAGE >= page.total" @click="offset += PAGE">Дальше</UiButton>
    </div>
  </div>
</template>

<style scoped>
.people-tables :deep(.people-role) {
  min-height: 2rem;
  gap: 0;
}
.people-tables :deep(.people-role > span:last-child) {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (min-width: 48rem) {
  .people-tables :deep(th),
  .people-tables :deep(td) {
    padding: 0.625rem 0.625rem;
  }
  .people-tables :deep(table[aria-label="Персоны"] th:first-child),
  .people-tables :deep(table[aria-label="Учётные записи"] th:nth-child(2)) {
    width: clamp(7rem, 16vw, 12rem);
  }
  .people-tables :deep(th:nth-child(3)) {
    width: clamp(5rem, 11vw, 8rem);
  }
  .people-tables :deep(th:nth-child(3)),
  .people-tables :deep(td:nth-child(3)) {
    overflow-wrap: anywhere;
  }
}

@media (prefers-reduced-motion: no-preference) {
  :global(dialog[data-ui-dialog][open]:has([data-people-dialog])) {
    animation: people-dialog-in 160ms ease-out;
  }
  :global(dialog[data-ui-dialog][open]:has([data-people-dialog])::backdrop) {
    animation: people-dialog-in 160ms ease-out;
  }
}
@keyframes people-dialog-in {
  from { opacity: 0; }
}
</style>
