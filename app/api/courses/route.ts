import { createCourse, listCourses } from "@/lib/courses/service";
import { apiHandler, readJson } from "@/lib/http";

export async function GET() {
  return apiHandler((user) => listCourses(user));
}

export async function POST(req: Request) {
  return apiHandler(async (user) => createCourse(user, await readJson(req)), 201);
}
