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

const omelet = "Омлет с сыром";
const toast = "Горячий бутерброд";
const salad = "Салат из огурцов и помидоров";
const estimate = (page) => page.locator(".dinner-estimate");

test("фильтры сохраняют выбор, объединяют категории без дублей и ограничивают время", async ({
  page,
}) => {
  await page.goto("/");
  await choose(page, "Куриная грудка");
  await button(page, "Фильтры").click();
  await button(page, "Гарнир").click();
  await button(page, "До 15 минут").click();
  await expect(page.locator("button.recipe")).toHaveCount(2);
  await expect(dish(page, zucchini)).toBeVisible();
  await expect(dish(page, "Стручковая фасоль")).toBeVisible();
  await choose(page, zucchini);
  await button(page, "Закуска").click();
  await expect(dish(page, zucchini)).toHaveCount(1);
  await expect(dish(page, zucchini)).toHaveAttribute("aria-pressed", "true");
  await expect(dish(page, salad)).toBeVisible();
  await page.getByRole("combobox").selectOption("time");
  const times = await page
    .locator(".recipe-meta strong")
    .evaluateAll((nodes) => nodes.map((el) => parseInt(el.textContent)));
  expect(times).toEqual([...times].sort((a, b) => a - b));
  await button(page, "Сбросить фильтры").click();
  await expect(page.locator("button.recipe")).toHaveCount(21);
  await expect(dish(page, "Куриная грудка")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await noOven(page);
  await expect(page.locator("dialog .kitchen-impact")).toContainText(
    "Куриная грудка",
  );
  await button(page, "Убрать и выбрать замену").click();
  await button(page, "Для моей кухни").click();
  await expect(dish(page, fish)).toHaveCount(0);
  await expect(dish(page, zucchini)).toHaveAttribute("aria-pressed", "true");
  await plan(page, grain);
  expect((await preview(page)).recipes).toHaveLength(2);
});

test("время всего ужина учитывает сковороду, быстрые пары сверены с планом и заменяют выбор явно", async ({
  page,
}) => {
  await page.goto("/");
  await choose(page, omelet, toast);
  await expect(estimate(page)).toContainText("около 18 мин");
  await expect(estimate(page)).toContainText("сковороде");
  await button(page, "Ужин за 15 минут").click();
  const options = page.locator(".quick-pairs button");
  await expect(options).toHaveCount(3);
  const omeletPair = options.filter({ hasText: omelet });
  await expect(omeletPair).toContainText(salad);
  await expect(omeletPair).not.toContainText(toast);
  await expect(omeletPair).toContainText("Заменить состав ужина");
  await omeletPair.click();
  await expect(estimate(page)).toContainText("около 13 мин");
  await expect(dish(page, toast)).toHaveAttribute("aria-pressed", "false");
  await plan(page);
  expect((await preview(page)).duration_seconds).toBe(750);
});

test("изменение кухни обновляет прогноз и набор быстрых пар", async ({
  page,
}) => {
  await page.goto("/");
  await choose(page, omelet, toast);
  await expect(estimate(page)).toContainText("сковороде");
  await page.locator(".kitchen-button").click();
  await button(page, "Увеличить количество: Сковороды").click();
  const updated = page.waitForRequest(
    (r) =>
      r.url().endsWith("/api/plans/estimate") &&
      r.postDataJSON().kitchen.pans === 2,
  );
  await button(page, "Сохранить настройки").click();
  await updated;
  await expect(estimate(page)).toContainText("Весь ужин");
  await expect(estimate(page)).not.toContainText("одной сковороде");
  await button(page, "Ужин за 15 минут").click();
  await expect(page.locator(".quick-pairs")).toBeVisible();
  await page.locator(".kitchen-button").click();
  await button(page, "Уменьшить количество: Сковороды").click({
    clickCount: 2,
  });
  await button(page, "Убрать и выбрать замену").click();
  await expect(page.locator(".quick-pairs button")).toHaveCount(1);
  await expect(estimate(page)).toHaveCount(0);
  await page.locator(".kitchen-button").click();
  await button(page, "Уменьшить количество: Кастрюли").click({ clickCount: 2 });
  await button(page, "Сохранить настройки").click();
  await expect(page.locator(".catalog-options")).toContainText("нет пар");
});

test("ошибка прогноза допускает повтор, старое время скрывается при изменении выбора", async ({
  page,
}) => {
  await page.route("**/api/plans/estimate", (r) => r.abort(), { times: 1 });
  await page.goto("/");
  await choose(page, omelet, toast);
  await button(page, "Пересчитать").click();
  await expect(estimate(page)).toContainText("около 18 мин");
  await choose(page, toast);
  await expect(estimate(page)).toHaveCount(0);
  await choose(page, salad);
  await expect(estimate(page)).toContainText("около 13 мин");
});
