/**
 * 入学诊断卷（20 题 · 5 个维度 × 4 题）
 * 目的：给两类学习者匹配不同起点轨道——
 *   A 打基础轨道：不熟悉编程，先补手感 + 读代码 + 预测执行；
 *   B 脱拐实战轨道：懂读代码但手写被 AI 代劳，直接进手写 + 审查 + 调优。
 * 答案均已用 Python 实测/逐项核对，解析放在每题 explanation。
 */

export type DiagnosticDimension = 'predict' | 'read' | 'debug' | 'write' | 'review';

export interface DiagnosticQuestion {
  id: string;
  dimension: DiagnosticDimension;
  /** 题干（纯文本，可含行内代码写法） */
  stem: string;
  /** 可选代码片段 */
  code?: string;
  options: string[];
  /** 正确选项下标（0-based） */
  answer: number;
  explanation: string;
}

export const DIAGNOSTIC_DIMENSIONS: Array<{
  key: DiagnosticDimension;
  label: string;
  short: string;
  bar: string;
}> = [
  { key: 'predict', label: '预测执行', short: '编程思维', bar: 'from-sky-500 to-cyan-400' },
  { key: 'read', label: '读代码', short: '代码理解', bar: 'from-violet-500 to-fuchsia-400' },
  { key: 'debug', label: '找错调试', short: '边界与 bug', bar: 'from-rose-500 to-red-400' },
  { key: 'write', label: '手写基础', short: '独立写代码', bar: 'from-emerald-500 to-green-400' },
  { key: 'review', label: '审查与调优', short: '审查 / 优化直觉', bar: 'from-amber-500 to-yellow-400' },
];

export const DIAGNOSTIC_QUESTIONS: DiagnosticQuestion[] = [
  // ==================== 预测执行 ====================
  {
    id: 'predict-1',
    dimension: 'predict',
    stem: '下面这段代码会输出什么？',
    code: 'nums = [1, 2, 3, 4]\nprint(nums[1:3], nums[-2:])',
    options: ['[2, 3] [3, 4]', '[2, 3] [4]', '[1, 2] [3, 4]', '[2] [3, 4]'],
    answer: 0,
    explanation: '切片 `nums[1:3]` 包含下标 1、2，不包含 3，所以是 `[2, 3]`；`nums[-2:]` 表示从倒数第二个元素到末尾，即 `[3, 4]`。',
  },
  {
    id: 'predict-2',
    dimension: 'predict',
    stem: '下面这段代码会输出什么？',
    code: 'total = 0\nfor i in range(1, 5):\n    if i % 2 == 0:\n        continue\n    total += i\nprint(total)',
    options: ['10', '6', '4', '9'],
    answer: 2,
    explanation: '`range(1, 5)` 包含 1~4、不含 5；`continue` 跳过所有偶数，只累加 1 和 3，结果 4。',
  },
  {
    id: 'predict-3',
    dimension: 'predict',
    stem: '下面这段代码会输出什么？',
    code: 'd = {}\nfor w in ["a", "b", "a", "c", "a"]:\n    d[w] = d.get(w, 0) + 1\nprint(len(d), d["a"])',
    options: ['2 3', '5 3', '3 2', '3 3'],
    answer: 3,
    explanation: '字典里只有 a、b、c 三个不同的键，所以 `len(d)` 是 3；a 出现 3 次，`d["a"]` 是 3。',
  },
  {
    id: 'predict-4',
    dimension: 'predict',
    stem: '连续调用两次 `add_item`，输出是什么？',
    code: 'def add_item(item, box=[]):\n    box.append(item)\n    return box\n\nprint(add_item(1))\nprint(add_item(2))',
    options: ['[1] 然后 [2]', '[1] 然后 [1, 2]', '[1] 然后 []', '第二次调用抛出异常'],
    answer: 1,
    explanation: '默认参数 `box=[]` 只在函数定义时创建一次，两次调用共用同一个列表：第一次得到 `[1]`，第二次继续在它后面追加变成 `[1, 2]`。需要新列表时应写成 `box=None` 再在函数里创建。',
  },
  // ==================== 读代码 ====================
  {
    id: 'read-1',
    dimension: 'read',
    stem: '下面函数调用后的输出是什么？',
    code: 'def f(nums):\n    seen = set()\n    out = []\n    for n in nums:\n        if n not in seen:\n            seen.add(n)\n            out.append(n)\n    return out\n\nprint(f([3, 1, 3, 2, 1]))',
    options: ['[3, 1, 2]', '[1, 2, 3]', '[3, 1, 2, 1]', '[3, 3, 1, 1, 2]'],
    answer: 0,
    explanation: '`seen` 记录出现过的元素，只有第一次见到的才追加到 `out`：3、1 保留，重复的 3、1 跳过，再遇到 2 追加，得到 `[3, 1, 2]`（去重且保持首次出现顺序）。',
  },
  {
    id: 'read-2',
    dimension: 'read',
    stem: '下面两次调用的输出是什么？',
    code: 'def g(s):\n    return s[::-1] == s\n\nprint(g("level"), g("Level"))',
    options: ['True True', 'True False', 'False True', 'False False'],
    answer: 1,
    explanation: '`s[::-1]` 反转字符串。"level" 反转后仍是 "level"，为 True；"Level" 反转后是 "leveL"，与原串大小写不同，为 False。',
  },
  {
    id: 'read-3',
    dimension: 'read',
    stem: '`h(4)` 的返回值是多少？',
    code: 'def h(n):\n    res = 1\n    while n > 1:\n        res *= n\n        n -= 1\n    return res',
    options: ['10', '12', '24', '120'],
    answer: 2,
    explanation: '循环依次乘 4、3、2，到 n = 1 停止：1 × 4 × 3 × 2 = 24（即 4 的阶乘）。',
  },
  {
    id: 'read-4',
    dimension: 'read',
    stem: '下面这段代码会输出什么？',
    code: 'def k(pairs):\n    out = {}\n    for key, val in pairs:\n        out[key] = out.get(key, 0) + val\n    return out\n\nprint(k([("a", 1), ("b", 2), ("a", 3)]))',
    options: ["{'a': 4, 'b': 2}", "{'a': 3, 'b': 2}", "{'a': 1, 'b': 2}", 'KeyError'],
    answer: 0,
    explanation: '`out.get(key, 0)` 在键不存在时返回 0，所以相同键会累加：a 先是 1 再 +3 变成 4，b 是 2。',
  },
  // ==================== 找错调试 ====================
  {
    id: 'debug-1',
    dimension: 'debug',
    stem: '调用 `last_element([10, 20, 30])` 会发生什么？',
    code: 'def last_element(nums):\n    return nums[len(nums)]',
    options: ['返回 30', '返回 10', '抛出 IndexError', '返回 None'],
    answer: 2,
    explanation: '长度为 3 的列表合法下标是 0、1、2，`len(nums)` 等于 3 已经越界。取最后一个元素应该用 `nums[-1]` 或 `nums[len(nums) - 1]`。',
  },
  {
    id: 'debug-2',
    dimension: 'debug',
    stem: '下面这段代码实际输出什么？',
    code: 'def is_even(n):\n    if n % 2 == 0:\n        print("even")\nprint(is_even(4))',
    options: ['只有一行 even', '先输出 even，再输出一行 None', '报错：函数没有返回值', '只有一行 True'],
    answer: 1,
    explanation: '`is_even` 只打印、没有 `return`，函数默认返回 `None`；外层 `print(is_even(4))` 又把这个返回值打印出来，所以多出一行 None。',
  },
  {
    id: 'debug-3',
    dimension: 'debug',
    stem: '调用 `average([])` 会发生什么？',
    code: 'def average(nums):\n    total = 0\n    for x in nums:\n        total += x\n    return total / len(nums)',
    options: ['输出 0', '输出 None', '抛出 ZeroDivisionError', '抛出 TypeError'],
    answer: 2,
    explanation: '空列表时 `len(nums)` 为 0，除以 0 抛出 ZeroDivisionError。函数一般应显式处理空输入（例如返回 0 或提前返回）。',
  },
  {
    id: 'debug-4',
    dimension: 'debug',
    stem: '`remove_item([1, 2, 2, 3], 2)` 的返回值是什么？',
    code: 'def remove_item(items, target):\n    for x in items:\n        if x == target:\n            items.remove(x)\n    return items',
    options: ['[1, 2, 3]，漏删了一个 2', '[1, 3]', '[1, 2, 2, 3]', '抛出 ValueError'],
    answer: 0,
    explanation: '一边遍历列表一边 `remove` 会让后面的元素前移，迭代器跳过紧挨着的下一个 2。稳妥写法是遍历副本 `for x in items[:]`，或用列表推导式返回新列表。',
  },
  // ==================== 手写基础 ====================
  {
    id: 'write-1',
    dimension: 'write',
    stem: '输入第一行是整数 n，后面给出 n 个整数（可能在同一行，也可能分多行）。哪种读法最稳妥？',
    options: [
      'n = int(input())\nnums = [int(input()) for _ in range(n)]',
      'data = sys.stdin.read().split()\nn = int(data[0])\nnums = list(map(int, data[1:1 + n]))',
      'n = int(input())\nnums = list(map(int, input().split()))',
      'nums = list(map(int, input().split()))\nn = len(nums)',
    ],
    answer: 1,
    explanation: '一次读入全部输入再按空白切分，能同时兼容「一行多个」和「多行一个」，也不会因为多余空行崩溃。其他写法要么假设了固定排版，要么根本没读 n。',
  },
  {
    id: 'write-2',
    dimension: 'write',
    stem: '要把字符串 `s` 反转得到新字符串，下面哪种写法正确？',
    options: ['s.reverse()', 's[::-1]', 'reversed(s)', 's[-1:0]'],
    answer: 1,
    explanation: '字符串没有 `reverse()` 方法；`reversed(s)` 返回的是迭代器，需要 `"".join(reversed(s))` 才是字符串；`s[-1:0]` 是空串。`s[::-1]` 直接得到反转后的字符串。',
  },
  {
    id: 'write-3',
    dimension: 'write',
    stem: '统计列表 `nums` 中每个数字出现的次数，哪种写法正确？',
    options: [
      'counts = {}\nfor x in nums:\n    counts[x] = counts.get(x, 0) + 1',
      'counts = {}\nfor x in nums:\n    counts[x] = 1',
      'counts = []\nfor x in nums:\n    counts[x] += 1',
      'counts = {}\nfor x in nums:\n    counts[x] += 1',
    ],
    answer: 0,
    explanation: '`counts.get(x, 0) + 1` 在键不存在时从 0 开始计数，存在时累加。第二种永远写成 1；第三种用列表下标存数字会越界；第四种第一次遇到新键就 KeyError。',
  },
  {
    id: 'write-4',
    dimension: 'write',
    stem: '第一行读入整数 n（n 可以为 0），第二行读入 n 个整数。为了让 n = 0、第二行为空行或整行缺失时都不崩溃，哪种读法最稳妥？',
    options: [
      'n = int(input())\nnums = list(map(int, input().split()))',
      'n = int(input())\nnums = [int(x) for x in input().split()]',
      'data = sys.stdin.read().split()\nn = int(data[0])\nnums = list(map(int, data[1:1 + n]))',
      'n = int(input())\nnums = [input() for _ in range(n)]',
    ],
    answer: 2,
    explanation: '`sys.stdin.read().split()` 在 n = 0 且第二行缺失时只会得到 `[n]`，切片 `data[1:1]` 是空列表，不会报错；前两种调用 `input()` 在行缺失时直接 EOFError；最后一种按行 `input()` 既没有转成 `int`，在「第二行给出 n 个整数」的格式下还会继续读下一行导致 EOFError。',
  },
  // ==================== 审查与调优 ====================
  {
    id: 'review-1',
    dimension: 'review',
    stem: '当 `nums` 有 10 万个元素且没有重复时，下面函数的最坏时间复杂度是？',
    code: 'def has_duplicate(nums):\n    for i in range(len(nums)):\n        for j in range(i + 1, len(nums)):\n            if nums[i] == nums[j]:\n                return True\n    return False',
    options: ['O(n)', 'O(n log n)', 'O(n²)', 'O(1)'],
    answer: 2,
    explanation: '两层循环两两比较，最坏情况要做约 n(n-1)/2 次比较，是 O(n²)。用集合一次遍历即可降到 O(n)：`seen = set()`，遇到已出现过的元素立即返回 True。',
  },
  {
    id: 'review-2',
    dimension: 'review',
    stem: '审查下面这段后端代码，它最大的安全风险是什么？',
    code: 'def find_user(conn, username):\n    sql = "SELECT * FROM users WHERE name = \'" + username + "\'"\n    return conn.execute(sql)',
    options: ['查询结果排序不稳定', 'SQL 注入', '内存泄漏', '只是写法啰嗦，没有风险'],
    answer: 1,
    explanation: '直接把用户输入拼进 SQL，传入 `\' OR \'1\'=\'1` 就能篡改语义，属于典型 SQL 注入。应改用参数化查询：`conn.execute("SELECT * FROM users WHERE name = ?", (username,))`。',
  },
  {
    id: 'review-3',
    dimension: 'review',
    stem: '下面函数在数组很大时很慢，最应该怎么优化？',
    code: 'def sum_above_avg(nums):\n    total = 0\n    for x in nums:\n        if x > sum(nums) / len(nums):\n            total += x\n    return total',
    options: [
      '把平均值提前算好存进变量，循环里只做比较',
      '把 for 循环改成 while 循环',
      '在循环里加 try / except 提速',
      '把 nums 转成字符串再比较',
    ],
    answer: 0,
    explanation: '`sum(nums) / len(nums)` 在每次迭代里都重新求和，整体退化成 O(n²)。循环不变量应提到循环外：`avg = sum(nums) / len(nums)` 后再遍历一次，复杂度降为 O(n)。注意空列表时原函数返回 0，提前计算平均值的版本要补上 `if not nums: return 0`，避免引入除零错误。',
  },
  {
    id: 'review-4',
    dimension: 'review',
    stem: '审查转账函数，最应该指出的缺陷是什么？',
    code: 'def transfer(conn, src, dst, amount):\n    conn.execute("UPDATE accounts SET balance = balance - ? WHERE id = ?", (amount, src))\n    if amount < 0:\n        raise ValueError("amount must be positive")\n    conn.execute("UPDATE accounts SET balance = balance + ? WHERE id = ?", (amount, dst))',
    options: [
      '参数化查询写法有误，应改成字符串拼接',
      '校验 `amount < 0` 放在第一条 UPDATE 之后，且两条 UPDATE 没有放进同一个事务，异常后第一条更新不会回滚',
      '第二条 UPDATE 应该先执行再校验',
      '没有缺陷，可以合并',
    ],
    answer: 1,
    explanation: '处理顺序不对：应先校验 `amount > 0` 再执行；而且两次更新要放进同一个显式事务（失败回滚），否则第一条 UPDATE 生效后抛异常或后续更新失败都不会回滚——`amount` 为负时第一条反而先给 src 加了钱，实测这笔变动会保留下来。',
  },
];
