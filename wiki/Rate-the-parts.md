# Rate the parts

How good is a part of your project, and what would make it better? The **Ratings** tab puts each part next to the three best repositories that do the same job. It shows what each of them is built with, how it does on a scale from 1 to 10, and what each of your commits did to that.

![Parts of a shop. Each one shows the technology and the rates of the project and of three other repositories, and what these do better](images/ratings.png)

Your coding agents make the comparison. CodingFlowNode works out the rates from their answers, so an agent cannot just write down a number. A rate only counts once a second agent has come to the same answers.

## Ask for a comparison

1. [Connect an agent](Work-with-agents.md#set-up), if you have not done so yet.
2. Commit your work. Each rate belongs to one commit.
3. Open **Ratings**, copy the request and give it to your agent. You can also name the part, as in "Rate how we store the cart".
4. Ask a second agent for the review. The tab shows a request for it as soon as a part waits.

The second agent can be another program, or another session of the same one. Open it while the first session still runs, and it gets a name of its own, such as `claude-code-2`. Later, add `"--as", "reviewer"` to the arguments in its MCP settings.

The agents need access to the web to read other repositories. The app itself stays offline and only shows the links. Press a link to copy it.

## Read a part

| Rate | The question behind it |
|---|---|
| **Ready** | Can people rely on it today? |
| **Mature** | Has it proven itself? |
| **Advanced** | How modern and capable is the technology? |
| **Rate** | The average of these three |
| **Innovation** | What does only one of the four do? |

- The table shows your project first and then the three others, each with the technology that it uses for this part.
- **What the best do better** lists what would raise your rate most.
- **Show the comparison** opens all criteria, with **Yes**, **Partly** or **No** for each repository. The button beside an answer copies the link to the place in the code that shows it. Below are the commits, how the three were chosen, and every later change.

10 does not mean perfect. It means that a part does everything that its three best repositories do.

## Which rates count

The large number at the top is the average of the active parts only.

| Group | What it means |
|---|---|
| **Active** | Somebody else came to the same answers, and the code is still the same. |
| **Waiting for a review** | Nobody else has checked it yet, or the two of them differ. |
| **Out of date** | A later commit or a finished task changed the part, or the comparison is older than 180 days. |
| **Not finished** | The criteria are fixed but not all answered, or something is missing. |

## How a comparison is made

### 1. Fix what will be compared

Before an agent looks for answers, it fixes the criteria and the three repositories.

- At least three criteria each for **Ready**, **Mature**, **Advanced** and **Innovation**, each with the reason why it matters for this part.
- Three repositories at a fixed version, each with the reason why it is comparable and one of the best.
- Where the agent looked, and at least two others that it left out, with the reason for each.

The criteria and the answers never come in the same step. Once answers were given, a change needs a reason, everybody can read it under **Changed after the first answers**, and that part of the review starts again.

### 2. Answer for one commit

The agent reads the code and answers each criterion for all four repositories. Every answer needs its source, and so does a **No**: the place where the agent looked. For another repository this is a link to its code at the fixed version. For yours it is a symbol on the map or a note.

The tools read the commit from Git themselves. Changes that are in no commit yet cannot be rated.

### 3. Somebody else checks it

A link that works does not prove that the answer is right. So a second agent gets the criteria and the sources, but not the answers, and answers for itself. It also says whether the criteria and the choice of repositories are fair.

- Where both agree, the answer stands. Every difference is listed, with its source.
- Nobody can review their own comparison, or a part that they worked on.
- If the two cannot agree, you decide with [`--review`](Check-the-work.md#what-only-you-decide).

## What each commit did

![The commits of a shop. Some have rates with an improvement or a regression, and those that nobody rated stay empty](images/commits.png)

**Commits** lists the newest commits with the parts that each one changed. **Show the comparison** has the same list for one part.

| Shown | What it means |
|---|---|
| **Improvement**, **Stagnation**, **Regression** | The rate went up, stayed the same or went down since the last reviewed result. Below it stands which criteria became better or worse. |
| **First rate** | There is nothing to compare it with yet. |
| **Not comparable** | The criteria, the repositories or the answers about them changed in between, so the difference would say nothing about your work. |
| **Not reviewed** | Nobody else has checked this result yet. |
| — | Nobody rated this commit. |

A commit only has a rate when somebody compared the part at that commit. CodingFlowNode never estimates one, and older commits stay empty. A result that somebody writes into the file by hand is not shown.

When a part gets worse, agents hear about the regression until somebody repairs it, and the overview of the **Project** tab lists it under **Unclear direction**.

## Each part has its own three

The best database is seldom also the best user interface. So the agent searches again for every part, and a large project can end up with hundreds of repositories. Press **Repositories** to see all of them, with the parts they are compared for, their version and their average rate. The filter finds a repository or a part by any word.

![All repositories that the parts of a project are compared with](images/repositories.png)

## How a rate is worked out

1. **Yes** counts fully, **Partly** counts half and **No** counts nothing.
2. A criterion weighs more when more of the three best do it. What none of them does weighs nothing.
3. The share that a repository reaches becomes a number from 1 to 10.

**Innovation** works differently, because something new has nobody to be compared with. It starts at 1, and everything that only this one of the four does adds 3, or half of that for **Partly**. It stays out of the average, so an unusual idea neither hides a weakness nor costs anything.

All four are measured in the same way.

## Honest rates

Agents have to be honest and may not favor any repository, yours included. This is one of the [fixed rules](Limits-for-agents.md#fixed-rules), and the tools refuse a comparison that breaks what they can check:

- At most a third of the criteria may be about something that only one of the four does. For **Innovation** it is half.
- Nobody gets a rate with fewer than three different repositories.
- Whoever seems to have no flaw is looked at a second time.
- A comparison that somebody changes by hand loses its rate.

Some things the tools cannot see: whether an agent looked at the code before it chose the criteria, whether a reviewer read the answers in the file, or whether two agents make the same mistake. Two sessions of the same model think alike, so a different program makes the better reviewer. Open a few links yourself when a rate matters to you.

## Ratings while agents work

An agent that takes a task on a rated part gets the comparison with it: what the others are built with, what they do better and where to read it. It writes its own code and does not copy theirs, because other projects have other needs and licenses. Once its work is in a commit, it answers the same criteria again, and the tab shows what the commit did.

The comparison has its own tools, `rate` and `rate_review`, and its own engine. It only reads your Git repository, and changes neither your map nor your tasks.
