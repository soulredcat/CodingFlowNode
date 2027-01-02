# Rate the parts

How good is a part of your project, and what would make it better? The **Ratings** tab puts each part next to the three best repositories that do the same job. It shows what each of them is built with, and how it does on a scale from 1 to 10.

![Three parts of a shop. Each one shows the technology and the rates of the project and of three other repositories, and what these do better](images/ratings.png)

Your coding agent makes the comparison. It looks for the repositories, reads their code and answers the same questions about all four. CodingFlowNode works out the rates from these answers, so an agent cannot just write down a number.

## Ask for a comparison

1. [Connect an agent](Work-with-agents.md#set-up), if you have not done so yet.
2. Open **Ratings**, copy the request and give it to your agent. You can also name the part, as in "Rate how we store the cart".
3. The parts appear one by one. The weakest comes first.

The agent needs access to the web to read other repositories. The app itself stays offline and only shows the links. Press a link to copy it.

## Read a part

| Rate | The question behind it |
|---|---|
| **Ready** | Can people rely on it today? |
| **Mature** | Has it proven itself? |
| **Advanced** | How modern and capable is the technology? |
| **Rate** | The average of the three |

- The table shows your project first and then the three others, each with the technology that it uses for this part.
- **What the best do better** lists what would raise your rate most.
- **Show the comparison** opens all questions, with **Yes**, **Partly** or **No** for each repository. The button beside an answer copies the link to the place in the code that shows it.
- **Out of date** means that somebody finished work on this part after the comparison.
- **Compared by** names the agent, and says when it compared its own work.

10 does not mean perfect. It means that a part does everything that its three best repositories do.

## Each part has its own three

The best database is seldom also the best user interface. So the agent searches again for every part, and a large project can end up with hundreds of repositories. Press **Repositories** to see all of them, with the parts they are compared for, their version and their average rate. The filter finds a repository or a part by any word.

![All repositories that the parts of a project are compared with](images/repositories.png)

## How a rate is worked out

Each part has at least three questions for each of **Ready**, **Mature** and **Advanced**.

1. **Yes** counts fully, **Partly** counts half and **No** counts nothing.
2. A question weighs more when more of the three best do it. What none of them does weighs nothing.
3. The share that a repository reaches becomes a number from 1 to 10.

All four are measured in the same way.

## Honest rates

Agents have to be honest and may not favor any repository, yours included. This is one of the [fixed rules](Limits-for-agents.md#fixed-rules), and the tools refuse a comparison that breaks what they can check:

- Every answer needs its source. For another repository this is a link to its code at a fixed version. For yours it is a symbol on the map or a note.
- A **No** needs a source as well: the place where the agent looked.
- At most a third of the questions may be about something that only one of the four does. Otherwise the questions are chosen to make it look good.
- Nobody gets a rate with fewer than three different repositories.
- Whoever seems to have no flaw is looked at a second time.
- A comparison that somebody changes by hand loses its rate.

The tools cannot tell whether an agent read the code well. Open a few links yourself when a rate matters to you.

## Ratings while agents work

An agent that takes a task on a rated part gets the comparison with it: what the others are built with, what they do better and where to read it. It writes its own code and does not copy theirs, because other projects have other needs and licenses. When it is done, the tools remind it to compare again.

The comparison has its own tool, `rate`, and its own engine. It changes neither your map nor your tasks.
