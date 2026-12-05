/** Название сервиса, гимназия и хаб приложений - для шапки, футера и заголовков вкладок. */
import { createBrand } from 'sk-ui'

export const brand = createBrand('Конкурсы', { logo: '/app-logo.png' })
export const { SERVICE_NAME, SCHOOL, HUB, pageTitle } = brand
