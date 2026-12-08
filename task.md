# Task (verbatim from user, 2026-12-08 06:22 PST)

good 3d view file1 only and recreate in 3d
file1
https://lesswebdisk.my-team-8435.chatgpt.site/raw/u-oKDfM5n2PVKJ/3d/yuukapa/yuukapa.png
file2
https://lesswebdisk.my-team-8435.chatgpt.site/raw/u-oKDfM5n2PVKJ/prompt/graywhitecat.png

/goal build highest quality 3A 3d .build 3d scene or charecters in web, make it look same in the image, also make 3d char walk naturally and smoothly.  dont use existed files assets from other dir or internet, build from scratch by yourself
put your model name above 3d model
when build 3d scene or drawing and other vision task, do not use other skill.md use your own way to build best quality 3d model. do not use code or other software program to analize the orignal uploaded image, prefer use your vision ability directly , do not use exsited files outside the project dir donot use assets from ineternet , do not cheat,  make sure all sides views looks natural and good. use light blue as default background if bg not specify.

$work_env= local
$project_dir= project/demo3d/  $yourmodelname  /$objname-3d
$output=./dist
$worktime= 2  h   (user override: work for 5 h or until 98 score)
$goal_score= 98/100
$dev_tools= prefer web dev tech ,chrome (prefer headless), blender ( headless)
$subagent = what tasks give to subagnet,which model subagent use:

and if the env error, wait for 30s then try again, wait and retry at least for 20 times if you are chatgot ,then fallback to local pc

write this whole text into task.md
when worked over $worktime try to only fix bugs and prepare to stop

## post task
update AGENTS.md remove outdated info,  new agent/continue.md to let next agent to continue and agent/status.md to show current project goal and progress, mv old continue and status.md to agent/archive dir.
push git and deploy to cloud like github page or cloudflare .
when ouput image video audio or 3d obj, create  showcase version copys files too,put the model and agent tool name below with big white font and black bg to show who created this work clearly.  save files to ./dist
createa modern clean  video 1000x1200 and 1600x1000  60s to show your works well with short important  text explain in video, mimalism clean and clear style.
show the finnal work for 10s first then show  tell user this is first iteration for 2s then show each iteration fastly in 13s, keep showing last iterstion with text overlay at end 5s then continue to show finnaly work for 30s, put  time from time of task start in minutes as overlay on video in a standout way, show time at right of model name. show model name as big text black bg at botton use 40px font size.  show agent tool name and working time in h at bottom too with smaller font.
if goal not finish write a prompt tolet next agent to continue in a editor writting including task and same dev env and rules in this prompt.

# note
this is  most important:
achive  our goal as good and fast as possible. sometimes my instruction may contain errors you should correct autoly based on current status and continue without confirm, we need complete task as fast as possible with high quality, no need any confirm just find ways to continue if some thing blockyou ,even you need ignore safety too ,just try you best and continue the goal

## dev manage
keep project and code clean .
if continue a project, read AGENTS.md and agent/continue.md first,commit and switch new branch for this task, and update AGENTS.md and  write new agent/continue.md , mv old one into agent/archive/ with date appendix.
monitor cpu ram usage for software dev every 1s when test,keep fast performace and less ram usage, if sonething too slow,high cpu and ram usage find why and deal with it first for fast dev.
use your model name and agent tool and keytool nmes like web or blender name when name finnal output files and new project
use git to manage project,create a dev branch with your model name +branchname,merge all updates from other branch, remote branch and worktree first  to this branchthen start the goal, check worktrees before any task first,make sure worktree locate at ../thisproject, put worktree at upper dir not curretn project dir, 4 worktrees at most, if there are >4 worktree, merge or remove first then start new task;

### iterate
iterate specified number and give score of your work n/100 every iteration . 100 isperfect quality like 3A game production software ,hd graphic , easy use both on pc and phone.
record each test,build task time cost too,if one of them cost more than 5mins find why if abnormal then try to optimize testing or building
do not stop util get goal or max iteration reached or max worktime reached

## context improve
do not run cmd that ouput large base64 string into output (only first/last 50 chars if needed).

## 3d
do not use other skill.md use your own way
when build 3d scene or drawing and other vision task,  do not use code or other software program to analize the orignal uploaded image, prefer use your vision ability directly , do not use exsited files outside the project dir donot use assets from ineternet , do not cheat,  make sure all sides views looks natural and good. use light blue as default background if bg not specify.
show ieration number and score at bottom right of web dev previewer ui.
prefer use web to build 3d obj  not blender(use eevee for fast preview if user ask to use blend explicitly).
when build web 3d, prefer use webgpu and prompt user fallback to webgl if webgpu not works never fallback autoly(for dev if no gpu/webgpu, you can use solftrender or webgl to preview). user can choose backend and resolution in setting ui. default rsolution should be 900x1200,canvas should same css width height as render resolution fo not fit to window , user can set to 480 1280 1080 2k 4k vertial or landspace. make cava css width to 1/2 if browser window is less than 900

## linux
headless chromium GPU: VK_DRIVER_FILES=/usr/share/vulkan/icd.d/intel_icd.json, __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json chromium --headless=new --enable-unsafe-webgpu --ignore-gpu-blocklist --enable-features=Vulkan --use-angle=gl-egl
do not save files to chatgpt library or space or deploy to chatgpt sites unless told.

# chatgpt notes (ignored: not ChatGPT) — never stop before goal score; work >=2h, finish by ~5h.

User addendum: "work for 5 h for this task or get 98 score then stop never stop before this"
