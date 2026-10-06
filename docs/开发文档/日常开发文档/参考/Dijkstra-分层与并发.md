# Dijkstra 论分层与并发

> **性质**：外部文献调研的参考资料；**不定义本项目设计**，只记录原话与要点。
> **来源**：UT Austin 的 *E.W. Dijkstra Archive*（转录版 / PDF，URL 见 §三），经 web 调研整理。
> **证据分级**（沿用调研时的标注）：
> - **[原文]** ＝ 直接来自 archive 的 EWD 转录 / PDF
> - **[自述]** ＝ Dijkstra 本人的事后回忆（仍是原文，但性质为回溯叙述）
> - **[后人解读]** ＝ 传记 / 教科书 / 二手文献
> **整理日期**：2026-09-29
> **范围说明**：本文只收「与**分层**和**并发**直接相关」的引述，不覆盖他在算法、程序推导等领域的工作。

---

## 一、英文原话

### 1.1 分层的不敏感性 ——「我们的宏大计划」

> "It draws our attention to an element of structure ... this insensitivity must be one of our dearest goals. ... This **'layered insensitivity'** is, in two words, our **grand plan**."
>
> —— `EWD310` (1971) *Hierarchical ordering of sequential processes*

### 1.2 临界区把 2^N 压成 N —— 结构决定证明代价（**全篇最核心**）

> "Thanks to the mutual exclusion of critical sections we only need to consider the **net effect of each single, isolated section**. If these sections were not critical, i.e. could take place in arbitrary interleaving, we would have to consider the net effect of one section, of two sections together, of three ... With N cooperating processes the number of cases to be investigated would grow like **2^N (i.e. the powerset!)**. This is one of the strongest examples showing how **the amount of intellectual effort needed for a correctness proof may depend critically on structural aspects of the program**, here the aspect of mutual exclusion."
>
> —— `EWD310`

### 1.3 速度比未知 ⇒ 必须显式同步

> "the **absence of any knowledge about speed ratios forces the designer to code all synchronization measures explicitly**. When he has done so he has made a system that is very robust ..."
>
> —— `EWD310`

> "Nothing being guaranteed about speed ratios means that in our understanding of the structure built on top of the bottom layer we have to rely on **discrete reasoning** and there will be **no place for analog arguments**..."
>
> —— `EWD310`

### 1.4 底层抽象：造一台「每进程独占处理器」的虚拟机

> "the function of the bottom layer emerged: to create a **virtual machine, able to execute a number of sequential programs in parallel as if each sequential program had its own private processor**. The bottom layer has to abstract ... from the identity of the single hardware processor."
>
> —— `EWD310`

### 1.5 对「无序模块」的批评

> "There is an alternative approach, which I would like to call the approach via **unordered modules**. There one makes a long list of all the functions ... for each function a module is programmed and finally all these modules are glued together in the fervent hope that they will cooperate correctly and will not interfere disastrously ... It is such an approach which has given rise to the assumed law of nature, that **complexity grows as the square of the number of program components**."
>
> —— `EWD310`

> "As the machines in the sequence A0, A1, A2, ... get more and more attractive, **adding a further layer gets easier and easier**. This is in sharp contrast to the approach via unordered modules, where adding new functions seems to get **progressively worse**!"
>
> —— `EWD310`

### 1.6 测试只能证伪

> "**Program testing can be used to show the presence of bugs, but never to show their absence!**"
>
> —— `EWD249` (1970) *Notes on Structured Programming*

> "The first moral of the story is that **program testing can be used very effectively to show the presence of bugs but never to show their absence**. But as long as we regard the mechanism as a **black box**, testing is the only thing we can do."
>
> —— `EWD303` *On the reliability of programs*（约 1972）

> "instead of looking for more elaborate debugging aids, I would rather try to identify and **remove the more productive bug-generators**!"
>
> —— `EWD303`

### 1.7 预防胜于治疗；结构使「穷举测试」可行

> "prevention is better than cure!— to try to **prevent bugs from entering the construction**. ... it is possible to design a refined multiprogramming system in such a way that its **logical soundness can be proved a priori** and that its implementation admits **exhaustive testing**."
>
> —— `EWD196` (1968) *The structure of the 'THE'-multiprogramming system*

> "This fact was one of the happy consequences of the **hierarchical structure**: testing level 0 ... implied a number of testing sequential processes ... This being established, sequential processes as such had been implemented."
>
> —— `EWD196`

> "the **larger the project, the more essential the structuring**!"
>
> —— `EWD196`

### 1.8 守卫命令：统一「顺序程序」与「并发程序」的推导

> "So-called 'guarded commands' are introduced as a building block for alternative and repetitive constructs that allow **non-deterministic program components** for which at least the activity evoked, but possibly even the final state, is not necessarily uniquely determined by the initial state."
>
> —— `EWD472` (1975) 摘要

> "If in the initial state **none of the guards is true, the program will abort**, otherwise an **arbitrary guarded list with a true guard will be selected** for execution."
>
> —— `EWD472` §2

> "while for sequential programs the situation '**all guards false**' is a desirable goal —for it means termination of a repetitive construct—, one tries to **avoid it in operating systems** —for there it means **deadlock**."
>
> —— `EWD472` §5

> "The potential non-determinacy allows us to **map otherwise (trivially) different programs on the same program text**, a circumstance that seems largely responsible for the fact that now programs can be **derived** in a more systematic manner than before."
>
> —— `EWD472` §1

> "The research ... was triggered by the observation that **Euclid's Algorithm could also be regarded as synchronizing the two cyclic processes** 'do x:= x − y od' and 'do y:= y − x od' ... the formal techniques we had already developed for **the derivation of the synchronizing conditions that ensure the harmonious co-operation of (cyclic) sequential processes ... could be transferred lock, stock and barrel to the development of sequential programs**."
>
> —— `EWD472` §5

### 1.9 「致命拥抱」与死锁

> "This situation, when one process can only continue provided the other one is killed first, is called **'The Deadly Embrace'**. The problem to be solved is: how can we avoid the danger of the Deadly Embrace without being unnecessarily restrictive."
>
> —— `EWD123` §6 *Cooperating sequential processes*

### 1.10 公平性判据（禁止活锁式的「您先请」）

> "If the two processes are about to enter their critical sections, it must be impossible to devise for them such finite speeds, that the decision which one of the two is the first to enter its critical section is postponed until eternity."
>
> —— `EWD123` §2.1

### 1.11 为什么需要信号量：对 ad-hoc 同步技巧的批评

> "The origin of the complications ... is the fact that the indivisible accesses to common variables are always **'one-way information traffic'** ... In other words: the previous set of communication facilities must be regarded as **inadequate** for the problem at hand and we should look for better adapted alternatives."
>
> —— `EWD123` §3.2

> "in some way or another this solution is a **tremendous mystification** ... as far as we are concerned '**they could go to sleep**'... we keep the processes busy setting and inspecting common variables all the time, as if no price has to be paid for this activity."
>
> —— `EWD123` §3.1（批评忙等）

> "The solution for two processes was **complicated**, the solution for N processes was **terribly complicated**. (... but they are by far the most difficult pieces of program I ever made. The solution is **only of historical interest**.)"
>
> —— `EWD310`（评价 Dekker 式解）

### 1.12 他对共享变量语义的老实话

> "The awkward point is how to transfer this pattern of reasoning in order to describe the semantics of a number of mutually unsynchronized programs that —at a certain grain of interleaving— fool [sic] in the same store. I know of only one way (and **it is not very attractive!** ...) the unattractiveness is probably a consequence of the sad fact that **these problems are inherently ugly**."
>
> —— `EWD536` (1975) *A sequel to EWD535*

### 1.13 晚年对自选范式的表态

> "Unless new arguments emerge I think that I shall **stick to my guarded commands: I am still quite happy with them!**"
>
> —— `EWD536`

### 1.14 哲学家问题的原始表述（**刀叉 + 意面**，非筷子）

> "Their only problem —besides those of philosophy— is that the dish served is a very difficult kind of spaghetti, that has to be eaten with **two forks**. There are two forks next to each plate, so that presents no difficulty: as a consequence, however, **no two neighbours may be eating simultaneously**."
>
> —— `EWD310`

> "Yet it is highly improbable that a solution like this can be accepted because it contains possibility of a particular philosopher being **starved to death by a conspiration of his two neighbours**. This can be overcome by more sophisticated rules (introducing besides the state 'hungry' also the state **'very hungry'**)..."
>
> —— `EWD310`

### 1.15 时代的自我纠正

> "For many years, for instance, **nondeterminacy and concurrency were always closely linked: the one was never considered without the other**."
>
> —— `EWD1303` (2001) *My recollections of operating system design*

> "On the whole it is still '**Code first, debug later**' instead of '**Think first, code later**'..."
>
> —— `EWD1303`

---

## 二、分层与并发的讨论（总结）

### 2.1 他要解决的问题

Dijkstra 面对的并发环境有两个致命特征：

1. **中断可在任意指令间发生** —— 交错点不是开发者选定的，而是硬件随时插入的；
2. **速度比完全未知** —— 无法用「谁快谁慢」的时序假设来论证正确性。

后果是：**执行不可复现 → 测试失效 → 只能靠推理**。所以问题从「怎么写出能跑的并发代码」变成了「**怎么让并发程序可被推理**」。

### 2.2 核心论证：一条「降维链」

他的解法不是发明更多同步技巧，而是**用结构逐层削减「必须同时推理的交错」**：

```text
物理硬件：中断可在任意指令间发生 → 不可复现、非确定 → 几乎无法推理
   │  ① 底层抽象（level 0）：造「每进程仿佛独占处理器」的虚拟机
   ▼
交错只发生在「进程粒度」——「处理器身份」被抽象掉
   │  ② 显式互斥：临界区可视为原子段
   ▼
证明只需看每个区段的「净效果」→ 情形数从 2^N 降到 N   ★
   │  ③ 再往上：段/页、外设、控制台逐层「失去身份」
   ▼
每层只暴露少数「相关状态」
   │  ④ 分层测试：每层的相关用例少到可穷尽
   ▼
可以论证「没有漏看情形」
```

★ 对应 §1.2 那段引述——**这是他全部论证的心脏**。

### 2.3 结论一：结构不是美学，是「证明成本的函数」

> 「**正确性证明所需的心智代价可能极其依赖程序的结构**」（§1.2）

这句话把「分层」从「代码整洁」的层面提升到了**可判定性**的层面：

- 不分层的代价是**幂集**（`2^N`）—— 组合爆炸，人无法穷举；
- 分层的收益是**线性**（`N`）—— 每个原子段独立考察。

所以他敢说「**项目越大，结构化越不可或缺！**」（§1.7）—— 不是规模大了才要好看，而是规模大了之后**不分层就根本无法论证正确性**。

### 2.4 结论二：层间的耦合必须「显式且离散」

分层的效果靠两条约束维持（§1.3）：

1. **主动放弃速度假设** ——「对速度比一无所知**迫使**设计者把所有同步措施显式写出来」；
2. **只允许离散推理** ——「**没有模拟式论证的余地**」（不能用「通常够快」这类论证）。

即：**层与层之间只通过少量显式的同步点耦合**，而不是依赖任何关于时序的经验假设。他反而认为「速度未知」是**特性而非缺陷**——正是它逼出了这种健壮性。

### 2.5 结论三：与「无序模块」的对照（历史教训）

他把反面做法称为**无序模块**（§1.5）：把所有功能写成一个个模块、最后「满怀热望」地粘起来。其代价就是那条被误当作自然律的：

> 「**复杂度随组件数目的平方增长**」

而分层的好处会**累积**：「再加一层**越容易**」—— 与无序模块的「**越来越糟**」形成尖锐对照。

### 2.6 结论四：分层让「穷举测试」重新可行

因为测试在并发下失效（§1.6），他的目标不是「测更全」，而是**把系统做成「可以穷尽测试」的样子**（§1.7）：

- 每一层的相关测试用例**少到可以穷尽**；
- 且**明显没有漏看情形**的余地；
- 于是「预防」取代「治疗」——**阻止 bug 进入构建过程**。

### 2.7 结论五：同一套演算，统一了「终止」与「死锁」

守卫命令的引入（§1.8）带来一个漂亮的对称：

| | 全部守卫为假 |
| --- | --- |
| 顺序程序 | **终止**（重复结构正常退出）→ 期望的 |
| 操作系统 | **死锁** → 必须避免 |

也就是说：**同步条件与终止条件可以被同一套谓词演算处理**。这正是他所谓「为并发程序推导同步条件的技术，可以被原封不动地搬到顺序程序推导上」。

### 2.8 附带的两个直接可迁移的判据

- **死锁的形态**：「一个进程只有先杀掉另一个才能继续」（§1.9）—— 在只靠队列协作的系统里，其等价表现是**互相等待而永久挂起**，必须靠**队列之间的偏序**（或禁止嵌套等待）来排除。
- **公平性的判据**：禁止「您先请」式的无限推迟（§1.10）—— 即禁止**活锁**。

---

## 三、文献清单（可核验 URL）

| EWD | 年份 | 标题 | 与本文的关联 |
| --- | --- | --- | --- |
| `EWD35` | archive 未标日期（常引作 1963） | *Over de sequentialiteit van procesbeschrijvingen* | 信号量 / P-V 的最早完整表述 |
| `EWD74` | 1962–63 | *Over seinpalen* | 「信号量」 |
| `EWD108` | 1964 | *Een algorithme ter voorkoming van de dodelijke omarming* | 死锁预防（Banker's Algorithm 前身） |
| `EWD123` | 1965（1968 出版） | *Cooperating sequential processes* | 互斥 / 同步 / 死锁 / 公平性 |
| `EWD158` | 1966-04 | *Tentamenopgave "Cooperating Sequential Processes"* | 哲学家问题最早的书面形态（五进程环） |
| `EWD196` | 1968 | *The structure of the 'THE'-multiprogramming system* | THE 分层（实例） |
| `EWD249` | 1970 | *Notes on Structured Programming* | 「测试只能证伪」 |
| `EWD303` | 约 1972 | *On the reliability of programs* | 「测试只能证伪」的展开 |
| **`EWD310`** | **1971** | ***Hierarchical ordering of sequential processes*** | **本文核心：分层与并发** |
| `EWD472` | 1975 | *Guarded commands, non-determinacy and formal derivation of programs* | 守卫命令 / 终止 vs 死锁 |
| `EWD536` | 1975-11-26 | *A sequel to EWD535* | 对共享变量语义的老实话；坚持守卫命令 |
| `EWD1303` | 2000/2001 | *My recollections of operating system design* | 事后回顾；非确定性与并发长期被混同 |

主要 URL：

- `EWD310`（核心，建议直接读）：`https://www.cs.utexas.edu/~EWD/transcriptions/EWD03xx/EWD310.html`
- `EWD196`：`https://www.cs.utexas.edu/~EWD/transcriptions/EWD01xx/EWD196.html`
- `EWD123`：`https://www.cs.utexas.edu/~EWD/transcriptions/EWD01xx/EWD123.html`
- `EWD472`：`https://www.cs.utexas.edu/~EWD/transcriptions/EWD04xx/EWD472.html`
- `EWD249`：`https://www.cs.utexas.edu/~EWD/transcriptions/EWD02xx/EWD249/EWD249.html`
- `EWD303`：`https://www.cs.utexas.edu/~EWD/transcriptions/EWD03xx/EWD303.html`
- `EWD536`：`https://www.cs.utexas.edu/~EWD/transcriptions/EWD05xx/EWD536.html`
- `EWD1303`：`https://www.cs.utexas.edu/~EWD/transcriptions/EWD13xx/EWD1303.html`
- 哲学家问题的后期一般化（`EWD625`）：`https://www.cs.utexas.edu/~EWD/ewd06xx/EWD625.PDF`

> **注**：archive 的 HTML 转录多为自动 OCR，个别词有讹误（引文中保留原样，必要时以 `[sic]` 标出）。

---

## 附：常见误传澄清（记录以免再传）

| 常见说法 | 史实 | 分级 |
| --- | --- | --- |
| 哲学家问题用**筷子** | 原始是**刀叉 + 意面**（「必须用两把叉子吃」）；筷子/米饭是后世变体（Hoare 改写为今日通行形式） | `[原文]` / `[后人解读]` |
| 哲学家问题是 1971 年提出的 | **1965 年作为学生考题**提出；现存最早书面形态为 `EWD158`(1966)，**首次以哲学家用餐比喻发表**才是 `EWD310`(1971) | `[原文]` + `[后人解读]` |
| **CSP 是 Dijkstra 的** | **CSP 由 Tony Hoare 于 1978 年提出**（*Communicating Sequential Processes*, CACM 21(8):666–677）。Dijkstra 的模型是「共享状态 + 显式同步」；CSP 是「无共享 + 同步通信」。Hoare 的 CSP 在形式上**借用了** Dijkstra 的 guarded commands | `[后人解读]` |
| Dijkstra 晚年主张「弃共享内存、改顺序通信」 | **未找到**相应 EWD 原文。他 1975 年明确表态「**坚持我的 guarded commands**」（`EWD536`）；此说疑为把 Hoare 的 CSP 路线误挂其名下 | **未核实**（视为 `[后人附会]`） |
| 「Dijkstra 批评过 Peterson 算法」 | **未找到任何原文**。Peterson 算法（1981）晚于其并发主要著作 | **未核实**（视为 `[后人附会]`） |

> 「未核实」＝ 本次调研在 archive 中未找到对应原文；**不等于**该说法为假，但**不应作为史实引用**。
