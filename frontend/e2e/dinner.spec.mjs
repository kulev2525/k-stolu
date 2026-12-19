import { test, expect } from "@playwright/test";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const dish = (page, name) => page.locator("button.recipe", { hasText: name });
const search = (page) => page.getByRole("searchbox");
const formName = (page) => page.getByLabel("Название блюда");
const saved = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("k-stolu:cooking:v1")));

async function checkWidth(page) {
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBe(0);
}

test("поиск учитывает е/ё и порядок слов, очистка возвращает каталог", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("button.recipe")).toHaveCount(21);
  await search(page).fill("   картоФЕЛЬ   запеченный ");
  await expect(dish(page, "Запечённый картофель")).toBeVisible();
  await expect(page.locator("button.recipe")).toHaveCount(1);
  await search(page).fill("борщ");
  await expect(page.getByText(/ничего не найдено/)).toBeVisible();
  await button(page, "Очистить поиск").click();
  await expect(page.locator("button.recipe")).toHaveCount(21);
});

test("черновик своего блюда переживает выход и обновление, сохранение очищает его", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Своё блюдо").click();
  await formName(page).fill("Печёное яблоко");
  await page.locator("[name=ingredients]").fill("Яблоко, 1 шт.\nКорица");
  await page.getByRole("checkbox", { name: "Духовка" }).check();
  await page.locator("[name=temperature]").fill("185");
  await page.locator("[name=preheat-minutes]").fill("8");
  await page.locator("[name=cook-minutes]").fill("20");
  await page.locator("[name=cook]").fill("Запечь яблоко");
  await button(page, "Нужны руки").click();
  await button(page, "К выбору блюд").click();
  await page.reload();
  await button(page, "Своё блюдо").click();
  await expect(formName(page)).toHaveValue("Печёное яблоко");
  await expect(page.locator("[name=ingredients]")).toHaveValue(
    "Яблоко, 1 шт.\nКорица",
  );
  await expect(page.locator("[name=temperature]")).toHaveValue("185");
  await expect(page.locator("[name=preheat-minutes]")).toHaveValue("8");
  await expect(page.locator("[name=cook]")).toHaveValue("Запечь яблоко");
  await expect(button(page, "Нужны руки")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await checkWidth(page);
  await button(page, "Сохранить блюдо").click();
  await search(page).fill("яблоко печеное");
  await expect(dish(page, "Печёное яблоко")).toBeVisible();
  await button(page, "Своё блюдо").click();
  await expect(formName(page)).toBeEmpty();
});

test("добавление из второй вкладки не стирает первый рецепт", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await Promise.all([page.goto("/"), other.goto("/")]);
  for (const [tab, name] of [
    [page, "Первый суп"],
    [other, "Второй суп"],
  ]) {
    await button(tab, "Своё блюдо").click();
    await formName(tab).fill(name);
    await tab.locator("[name=cook-minutes]").fill("20");
    await button(tab, "Сохранить блюдо").click();
    await expect(dish(tab, name)).toBeVisible();
  }
  await page.reload();
  await expect(dish(page, "Первый суп")).toBeVisible();
  await expect(dish(page, "Второй суп")).toBeVisible();
});

async function preview(page) {
  await page.goto("/");
  await dish(page, "Гречка с маслом").click();
  await dish(page, "Жареные кабачки").click();
  await button(page, "Составить план").click();
  await expect(page.locator(".plan-step")).toHaveCount(7);
}

for (const width of [360, 390, 1280]) {
  test(
    "план, продление и прерывание готовки при ширине " + width,
    async ({ page, context }) => {
      await page.setViewportSize({ width, height: 815 });
      await preview(page);
      await button(page, "Задать время подачи").click();
      await page.locator("#serving-target").fill("2030-12-24T19:30");
      await page.reload();
      await expect(page.locator("#serving-target")).toHaveValue(
        "2030-12-24T19:30",
      );
      await expect(page.locator(".plan-step")).toHaveCount(7);
      await checkWidth(page);
      await button(page, "Начать готовку сейчас").click();
      const current = page.locator("#current-step");
      await expect(current).toContainText("Промыть гречку");
      expect(
        await current.evaluate((el) =>
          parseFloat(getComputedStyle(el).fontSize),
        ),
      ).toBeGreaterThanOrEqual(28);
      expect(
        (await page.locator(".cook-current .cook-primary").boundingBox())
          .height,
      ).toBeGreaterThanOrEqual(52);
      const firstTimer = async () =>
        Object.values((await saved(page)).timers)[0];
      const before = await firstTimer();
      await page.getByText("Изменить таймер", { exact: true }).click();
      expect(
        (await button(page, "+2 мин").boundingBox()).height,
      ).toBeGreaterThanOrEqual(48);
      await button(page, "+2 мин").click();
      await expect
        .poll(
          async () =>
            Date.parse((await firstTimer()).endsAt) - Date.parse(before.endsAt),
        )
        .toBe(120000);
      await page.reload();
      await expect(current).toContainText("Промыть гречку");
      expect(
        Date.parse((await firstTimer()).endsAt) - Date.parse(before.endsAt),
      ).toBe(120000);
      await checkWidth(page);
      const other = await context.newPage();
      await other.goto("/");
      await expect(other.locator("#current-step")).toBeVisible();
      const stop = button(page, "Прервать готовку");
      page.once("dialog", (d) => d.dismiss());
      await stop.click();
      await expect(current).toBeVisible();
      page.once("dialog", (d) => d.accept());
      await stop.click();
      await expect(search(page)).toBeVisible();
      await expect(search(other)).toBeVisible();
      await page.reload();
      await expect(search(page)).toBeVisible();
      expect(await saved(page)).toBeNull();
      await expect(
        page.locator("button.recipe[aria-pressed=true]"),
      ).toHaveCount(0);
    },
  );
}

test("сброс формы только по подтверждению", async ({ page }) => {
  await page.goto("/");
  await button(page, "Своё блюдо").click();
  await formName(page).fill("Борщ");
  page.once("dialog", (d) => d.dismiss());
  await button(page, "Очистить черновик").click();
  await expect(formName(page)).toHaveValue("Борщ");
  page.once("dialog", (d) => d.accept());
  await button(page, "Очистить черновик").click();
  await expect(formName(page)).toBeEmpty();
  await page.reload();
  await button(page, "Своё блюдо").click();
  await expect(formName(page)).toBeEmpty();
});

test("при недоступности каталога есть повторная попытка", async ({ page }) => {
  await page.route("**/api/recipes", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(
    "Не удалось загрузить каталог",
  );
  await page.unroute("**/api/recipes");
  await button(page, "Повторить").click();
  await expect(dish(page, "Гречка с маслом")).toBeVisible();
});

test("полный ужин при 360 px, число нажатий и сохранение ответа", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2030-12-24T16:00:00Z") });
  await preview(page);
  await page.clock.pauseAt(new Date("2030-12-24T16:01:00Z"));
  await button(page, "Начать готовку").click();
  let actions = 0;
  for (let turn = 0; turn < 20; turn++) {
    await expect.poll(async () => (await saved(page))?.needsPlan).toBe(false);
    const session = await saved(page);
    const finished = Object.values(session.timers).filter(
      (t) => t.completedAt,
    ).length;
    if (finished === session.plan.steps.length) break;
    const now = await page.evaluate(() => Date.now());
    const deadlines = Object.values(session.timers)
      .filter((t) => !t.completedAt)
      .map((t) => Date.parse(t.endsAt));
    const next = session.plan.steps.find(
      (s) => !session.timers[JSON.stringify([s.recipe_id, s.id])],
    );
    if (next?.can_start)
      deadlines.push(Date.parse(session.startedAt) + next.start_seconds * 1000);
    const wait = Math.max(500, Math.min(...deadlines) - now);
    expect(Number.isFinite(wait)).toBeTruthy();
    await page.clock.fastForward(wait);
    await checkWidth(page);
    const control = page.locator(".cook-current .cook-primary");
    await expect(control).toBeVisible();
    await control.tap();
    actions++;
    await expect.poll(async () => (await saved(page)).actions).toBe(actions);
  }
  await expect(page.getByText("Ужин готов.", { exact: true })).toBeVisible();
  expect(actions).toBeLessThanOrEqual(7);
  console.log("Гречка и кабачки, 360 px:", actions, "нажатий на 7 шагов");
  await button(page, "Да").click();
  await expect(button(page, "Да")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(button(page, "Да")).toHaveAttribute("aria-pressed", "true");
  await checkWidth(page);
  await button(page, "Новый ужин").click();
  await expect(search(page)).toBeVisible();
});

test("прерывание из второй вкладки очищает исходный выбор и план", async ({
  page,
  context,
}) => {
  await preview(page);
  await button(page, "Начать готовку").click();
  await button(page, "К плану").click();
  const other = await context.newPage();
  await other.goto("/");
  other.once("dialog", (d) => d.accept());
  await button(other, "Прервать готовку").click();
  await expect(search(page)).toBeVisible();
  await expect(button(page, "Составить план")).toBeDisabled({ timeout: 2000 });
  await page.reload();
  await expect(button(page, "Составить план")).toBeDisabled();
  await expect(page.locator("button.recipe[aria-pressed=true]")).toHaveCount(0);
});

test("продукты из каталога и своего блюда остаются в плане при запрете копирования", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Своё блюдо").click();
  await formName(page).fill("Груша с мёдом");
  await page.locator("[name=cook-minutes]").fill("5");
  const field = page.locator("[name=ingredients]");
  await field.fill("а".repeat(201));
  await button(page, "Сохранить блюдо").click();
  await expect(page.getByRole("alert")).toContainText("200 символов");
  await field.fill("  Груша, 1 шт.  \n\nМёд, 1 ч. л.");
  await button(page, "Сохранить блюдо").click();
  await expect(page.locator(".recipe-details")).toContainText("Груша, 1 шт.");
  await dish(page, "Груша с мёдом").click();
  await dish(page, "Гречка с маслом").click();
  await button(page, "Составить план").click();
  await expect(page.locator(".ingredients")).toBeVisible();
  await page.reload();
  await page.getByText("Продукты на ужин").click();
  await expect(page.locator(".ingredients")).toContainText("Мёд, 1 ч. л.");
  await expect(page.locator(".ingredients")).toContainText(
    "Гречневая крупа, 150 г",
  );
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await button(page, "Скопировать список").click();
  const list = page.getByLabel("Список продуктов");
  await expect(list).toHaveValue(/Груша с мёдом\nГруша, 1 шт.\nМёд, 1 ч. л./);
  await expect(list).toHaveValue(/Гречка с маслом\nГречневая крупа/);
  await checkWidth(page);
});

test("кнопка копирует продукты по блюдам без изменения плана", async ({
  page,
}) => {
  await preview(page);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    }),
  );
  await page.getByText("Продукты на ужин").click();
  await button(page, "Скопировать список").click();
  await expect(page.getByText("Список скопирован.")).toBeVisible();
  const text = await page.evaluate(() => window.copied);
  expect(text).toContain("Гречка с маслом\nГречневая крупа, 150 г");
  expect(text).toContain("Жареные кабачки\nКабачок, 300 г");
  await expect(page.locator(".plan-step")).toHaveCount(7);
  await checkWidth(page);
});

test("у коротких шагов есть крупные кнопки, выбор сохраняется при повороте экрана", async ({
  page,
}) => {
  await preview(page);
  const controls = page.locator(".timeline-lane button");
  await expect(controls).toHaveCount(7);
  const compact = page.locator(".timeline-short").first();
  await expect(compact).toBeVisible();
  expect((await compact.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await compact.tap();
  await expect(compact).toHaveAttribute("aria-pressed", "true");
  const detail = page.locator(".timeline-detail p");
  const text = await detail.innerText();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator(".timeline-short")).toHaveCount(0);
  await expect(detail).toHaveText(text);
  await button(page, "По часам").click();
  for (const control of await controls.all()) {
    const area = await control.boundingBox();
    expect(Math.min(area.width, area.height)).toBeGreaterThanOrEqual(24);
    const label = await control.getAttribute("aria-label");
    expect(label).toContain(await control.textContent());
  }
  await controls.first().click();
  await expect(detail).toContainText("Промыть гречку");
});
