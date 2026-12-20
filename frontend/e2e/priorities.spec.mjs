import { test, expect } from "@playwright/test";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const dish = (page, name) => page.locator("button.recipe", { hasText: name });
const saved = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("k-stolu:cooking:v1")));
const preview = (page) =>
  page.evaluate(
    () => JSON.parse(sessionStorage.getItem("k-stolu:dinner-draft:v1")).preview,
  );
const waitReady = async (page) =>
  expect.poll(async () => (await saved(page))?.needsPlan).toBe(false);
const noOven = async (page) => {
  await page.locator(".kitchen-button").click();
  await page.getByRole("switch", { name: "Духовка" }).click();
};
async function choose(page, ...names) {
  for (const name of names) await dish(page, name).click();
}
async function plan(page, ...names) {
  await choose(page, ...names);
  await button(page, "Составить план").click();
  await expect(page.locator(".plan-intro")).toBeVisible();
}
async function cook(page) {
  await page.locator(".plan-cook").click();
  await waitReady(page);
}
const fish = "Треска в духовке";
const grain = "Гречка с маслом";
const zucchini = "Жареные кабачки";

test("порядок выбора не влияет на время и разрыв, цвета сохраняют порядок", async ({
  page,
}) => {
  await page.goto("/");
  const names = ["Куриная грудка", "Омлет с сыром", "Греческий салат"];
  for (const order of [names, [...names].reverse()]) {
    await plan(page, ...order);
    const p = await preview(page);
    expect(p.duration_seconds).toBeLessThanOrEqual(2640);
    expect(p.recipes[0].name).toContain(order[0]);
    expect(p.dishColors[p.recipes[0].id]).toEqual(1);
    await expect(page.locator(".dinner-stats")).toContainText("2 мин");
    await button(page, "К выбору блюд").click();
    await choose(page, ...order);
  }
});
test("при запуске план ужина с сырниками и салатом не удлиняется", async ({
  page,
}) => {
  await page.goto("/");
  await plan(page, grain, "Греческий салат", "Сырники из творога");
  const before = await preview(page);
  await cook(page);
  expect((await saved(page)).plan.duration_seconds).toBe(
    before.duration_seconds,
  );
  expect(before.duration_seconds).toBeLessThanOrEqual(37 * 60);
});
test("просроченный прогноз скрыт и на экране готовки, и на плане", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2030-12-24T15:00:00Z") });
  await page.goto("/");
  await plan(page, grain, zucchini);
  await page.clock.pauseAt(new Date("2030-12-24T15:01:00Z"));
  await cook(page);
  await page.clock.fastForward(30 * 60000);
  await expect(page.locator(".cook-forecast")).toContainText("Промыть гречку");
  await button(page, "К плану").click();
  await expect(page.locator(".plan-serving")).toContainText("Промыть гречку");
  await expect(page.locator(".plan-serving time")).toHaveCount(0);
  await button(page, "Продолжить готовку").click();
  await page.locator(".cook-options summary").click();
  await button(page, "+5 мин").click();
  await expect(page.locator(".cook-forecast")).toContainText("Подача около");
  await button(page, "К плану").click();
  await expect(page.locator(".plan-serving time")).toBeVisible();
});
test("кухня без изменений и отмена замены сохраняют план и цель", async ({
  page,
}) => {
  await page.goto("/");
  await plan(page, fish, grain);
  await button(page, "Задать время подачи").click();
  await page.locator("#serving-target").fill("2030-12-24T19:30");
  await page.locator(".kitchen-button").click();
  await button(page, "Сохранить настройки").click();
  await expect(page.locator("#serving-target")).toHaveValue("2030-12-24T19:30");
  await noOven(page);
  await expect(page.locator("dialog .kitchen-impact")).toContainText(fish);
  await button(page, "Отмена").click();
  await expect(page.locator("#serving-target")).toHaveValue("2030-12-24T19:30");
  await noOven(page);
  await button(page, "Убрать и выбрать замену").click();
  await expect(dish(page, fish)).toBeDisabled();
  await expect(dish(page, grain)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main .kitchen-impact")).toContainText("духовка");
  await plan(page, zucchini);
  await expect(page.locator("#serving-target")).toHaveValue("2030-12-24T19:30");
});
test("другая вкладка обновляет профиль и не перестраивает начатый ужин", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await page.goto("/");
  await other.goto("/");
  await plan(other, fish, grain);
  await noOven(page);
  await button(page, "Сохранить настройки").click();
  await expect(dish(other, fish)).toBeDisabled();
  await expect(other.locator("main .kitchen-impact")).toContainText(fish);
  await other.reload();
  await expect(dish(other, grain)).toHaveAttribute("aria-pressed", "true");
  await plan(other, zucchini);
  await cook(other);
  await page.locator(".kitchen-button").click();
  await page.getByRole("switch", { name: "Духовка" }).click();
  await button(page, "Сохранить настройки").click();
  await expect.poll(async () => (await saved(other)).kitchen.oven).toBe(false);
  await expect(other.locator("#current-step")).toBeVisible();
});
test("отмена убирает автозапуск, восстанавливает таймер в обеих вкладках", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await plan(page, grain, zucchini);
  await cook(page);
  const before = await saved(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator("#current-step")).toBeVisible();
  await waitReady(other);
  await page.locator(".cook-current .cook-primary").click();
  await expect(page.locator("#current-step")).toContainText("Добавить воду");
  await button(other, "Отменить «Готово»").click();
  for (const tab of [other, page]) {
    await expect(tab.locator("#current-step")).toContainText("Промыть гречку");
    await waitReady(tab);
    expect((await saved(tab)).timers).toEqual(before.timers);
    await expect(tab.locator(".undo-step")).toHaveCount(0);
  }
});
