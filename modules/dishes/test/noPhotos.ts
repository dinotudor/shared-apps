import { unusedStorage } from "@shared-apps/storage/testing";

/** DishesConfig for tests that never touch a photo: storage and its log are unused. */
export const noPhotos = {
  photos: unusedStorage,
  log: {
    error: () => {
      throw new Error("this test doesn't expect a photo to be logged");
    },
  },
};
