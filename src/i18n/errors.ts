export const en = {
  credentials: "Incorrect email or password.",
  rateLimit: "Try again in 15 minutes.",
  titleLength: "Enter a name between 1 and 100 characters.",
  missingProject: "Project not found.",
  noAccess: "You don’t have permission to edit this project.",
  loginRequired: "Sign in to Cutroom.",
  protectedDemo: "The published demo cannot be deleted.",
  requestFailed: "Couldn’t complete the request.",
} as const;
export const ru = {
  credentials: "Неверный email или пароль.",
  rateLimit: "Повторите попытку через 15 минут.",
  titleLength: "Введите название от 1 до 100 символов.",
  missingProject: "Проект не найден.",
  noAccess: "У вас нет доступа к редактированию.",
  loginRequired: "Войдите в Cutroom.",
  protectedDemo: "Опубликованное демо защищено от удаления.",
  requestFailed: "Не удалось выполнить запрос.",
} satisfies Record<keyof typeof en, string>;
