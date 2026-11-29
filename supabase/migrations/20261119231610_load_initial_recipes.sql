-- Initial catalog from recipes/catalog.yaml.
insert into public.recipes (id, name, ingredients) values
    ('buckwheat', 'Гречка с маслом', array['Гречневая крупа, 150 г', 'Вода, 300 мл', 'Сливочное масло, 15 г', 'Соль по вкусу']),
    ('fried-zucchini', 'Жареные кабачки', array['Кабачок, 300 г', 'Растительное масло, 1 ст. л.', 'Соль по вкусу']),
    ('roasted-potatoes', 'Запечённый картофель', array['Картофель, 500 г', 'Растительное масло, 1 ст. л.', 'Соль по вкусу']);

insert into public.recipe_steps (recipe_id, position, id, name, duration_seconds, active, temperature_celsius) values
    ('buckwheat', 1, 'rinse', 'Промыть гречку и переложить в кастрюлю', 120, true, null),
    ('buckwheat', 2, 'boil', 'Добавить воду и соль, довести до кипения', 300, true, null),
    ('buckwheat', 3, 'simmer', 'Варить под крышкой на слабом огне до впитывания воды', 900, false, null),
    ('buckwheat', 4, 'finish', 'Снять с огня, добавить масло и перемешать', 60, true, null),
    ('fried-zucchini', 1, 'slice', 'Нарезать кабачок кружками толщиной около 5 мм', 180, true, null),
    ('fried-zucchini', 2, 'fry', 'Разогреть масло и обжарить кабачки с обеих сторон до золотистой корочки', 480, true, null),
    ('fried-zucchini', 3, 'season', 'Переложить кабачки на тарелку и посолить', 60, true, null),
    ('roasted-potatoes', 1, 'turn-on-oven', 'Включить духовку на 200 °C', 30, true, 200),
    ('roasted-potatoes', 2, 'preheat', 'Дождаться разогрева духовки', 600, false, 200),
    ('roasted-potatoes', 3, 'prepare', 'Вымыть картофель, нарезать дольками, смешать с маслом и солью', 360, true, null),
    ('roasted-potatoes', 4, 'load-oven', 'Разложить дольки на противне в один слой и поставить в духовку', 120, true, 200),
    ('roasted-potatoes', 5, 'roast', 'Запекать картофель до мягкости', 1800, false, 200),
    ('roasted-potatoes', 6, 'finish', 'Проверить мягкость картофеля вилкой, вынуть противень и выключить духовку', 60, true, null);

insert into public.recipe_step_equipment (recipe_id, step_position, kind, quantity) values
    ('buckwheat', 1, 'pot', 1),
    ('buckwheat', 2, 'burner', 1),
    ('buckwheat', 2, 'pot', 1),
    ('buckwheat', 3, 'burner', 1),
    ('buckwheat', 3, 'pot', 1),
    ('buckwheat', 4, 'pot', 1),
    ('fried-zucchini', 2, 'burner', 1),
    ('fried-zucchini', 2, 'pan', 1),
    ('roasted-potatoes', 1, 'oven', 1),
    ('roasted-potatoes', 2, 'oven', 1),
    ('roasted-potatoes', 4, 'oven', 1),
    ('roasted-potatoes', 5, 'oven', 1),
    ('roasted-potatoes', 6, 'oven', 1);

insert into public.recipe_step_dependencies (recipe_id, step_position, prerequisite_position) values
    ('buckwheat', 2, 1),
    ('buckwheat', 3, 2),
    ('buckwheat', 4, 3),
    ('fried-zucchini', 2, 1),
    ('fried-zucchini', 3, 2),
    ('roasted-potatoes', 2, 1),
    ('roasted-potatoes', 4, 2),
    ('roasted-potatoes', 4, 3),
    ('roasted-potatoes', 5, 4),
    ('roasted-potatoes', 6, 5);
